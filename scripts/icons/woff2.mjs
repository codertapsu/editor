// Reads what the icon generator needs from a WOFF2 font (https://www.w3.org/TR/WOFF2/): its tables,
// the glyphs of its transformed glyf table, and its horizontal metrics. What the Material Symbols
// font doesn't use is refused rather than half read: font collections, an untransformed glyf table,
// composite glyphs and a transformed hmtx table.
import { brotliDecompressSync } from 'node:zlib';

// The tags a table directory entry names by index (WOFF2, section 4.1, table 3).
// prettier-ignore
const KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep',
  'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE',
  'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt',
  'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar',
  'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
];

/** Big-endian reads over a byte range, failing on a read past its end. */
export class Reader {
  constructor(bytes, start = 0, end = bytes.length) {
    this.bytes = bytes;
    this.at = start;
    this.end = end;
  }

  take(count) {
    if (this.at + count > this.end) {
      throw new Error('font: truncated data');
    }
    const at = this.at;
    this.at += count;
    return at;
  }

  u8() {
    return this.bytes.readUInt8(this.take(1));
  }

  i8() {
    return this.bytes.readInt8(this.take(1));
  }

  u16() {
    return this.bytes.readUInt16BE(this.take(2));
  }

  i16() {
    return this.bytes.readInt16BE(this.take(2));
  }

  u32() {
    return this.bytes.readUInt32BE(this.take(4));
  }

  slice(count) {
    const at = this.take(count);
    return this.bytes.subarray(at, at + count);
  }

  /** UIntBase128: 7 bits a byte, high bit set on all but the last, at most 5 bytes. */
  base128() {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.u8();
      if (i === 0 && byte === 0x80) {
        throw new Error('woff2: UIntBase128 with a leading zero');
      }
      if (value >= 2 ** 25) {
        throw new Error('woff2: UIntBase128 overflow');
      }
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) {
        return value;
      }
    }
    throw new Error('woff2: UIntBase128 longer than 5 bytes');
  }

  /** 255UInt16: one byte below 253, or a marker and one or two more. */
  u255() {
    const code = this.u8();
    if (code === 253) {
      return this.u16();
    }
    if (code === 255) {
      return 253 + this.u8();
    }
    if (code === 254) {
      return 506 + this.u8();
    }
    return code;
  }
}

/** The font's tables by tag: each one's data, and whether it is stored transformed. */
export function readWoff2(bytes) {
  const header = new Reader(bytes);
  if (header.u32() !== 0x774f4632) {
    throw new Error('not a WOFF2 font');
  }
  if (header.u32() === 0x74746366) {
    throw new Error('woff2: font collections are not supported');
  }
  if (header.u32() !== bytes.length) {
    throw new Error('woff2: the length in the header is not the file length');
  }
  const numTables = header.u16();
  header.take(2 + 4); // reserved, totalSfntSize
  const compressedSize = header.u32();
  header.take(2 + 2 + 4 + 4 + 4 + 4 + 4); // version, metadata and private blocks

  const directory = [];
  for (let i = 0; i < numTables; i++) {
    const flags = header.u8();
    const index = flags & 0x3f;
    const tag = index === 63 ? String.fromCharCode(...header.slice(4)) : KNOWN_TAGS[index];
    const version = flags >> 6;
    // glyf and loca are transformed at version 0 (3 is the null transform); other tables at any other.
    const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    const length = header.base128();
    directory.push({ tag, transformed, length: transformed ? header.base128() : length });
  }

  const data = brotliDecompressSync(header.slice(compressedSize));
  const tables = new Map();
  let at = 0;
  for (const { tag, transformed, length } of directory) {
    tables.set(tag, { transformed, data: data.subarray(at, at + length) });
    at += length;
  }
  if (at !== data.length) {
    throw new Error('woff2: the tables do not fill the decompressed data');
  }
  return tables;
}

// The coordinate deltas of one point from its flag and 1 to 4 bytes (WOFF2, section 5.2).
function triplet(flag, glyphs) {
  const withSign = (bit, value) => (bit & 1 ? value : -value);
  if (flag < 10) {
    return [0, withSign(flag, ((flag & 14) << 7) + glyphs.u8())];
  }
  if (flag < 20) {
    return [withSign(flag, (((flag - 10) & 14) << 7) + glyphs.u8()), 0];
  }
  if (flag < 84) {
    const b0 = flag - 20;
    const b1 = glyphs.u8();
    return [withSign(flag, 1 + (b0 & 0x30) + (b1 >> 4)), withSign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f))];
  }
  if (flag < 120) {
    const b0 = flag - 84;
    const dx = withSign(flag, 1 + (Math.floor(b0 / 12) << 8) + glyphs.u8());
    return [dx, withSign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + glyphs.u8())];
  }
  if (flag < 124) {
    const b0 = glyphs.u8();
    const b1 = glyphs.u8();
    const b2 = glyphs.u8();
    return [withSign(flag, (b0 << 4) + (b1 >> 4)), withSign(flag >> 1, ((b1 & 0x0f) << 8) + b2)];
  }
  const dx = withSign(flag, (glyphs.u8() << 8) + glyphs.u8());
  return [dx, withSign(flag >> 1, (glyphs.u8() << 8) + glyphs.u8())];
}

/**
 * The glyphs of a transformed glyf table (WOFF2, section 5): each one's contours, each a list of
 * points `{ x, y, onCurve }`, and its xMin.
 */
export function readGlyphs(glyf) {
  if (!glyf?.transformed) {
    throw new Error('woff2: an untransformed glyf table is not supported');
  }
  const header = new Reader(glyf.data);
  header.take(2); // reserved
  header.take(2); // optionFlags
  const numGlyphs = header.u16();
  header.take(2); // indexFormat
  const sizes = Array.from({ length: 7 }, () => header.u32());
  let at = header.at;
  // The composite stream (the fifth) goes unread: composite glyphs are refused.
  const [counts, points, flags, glyphs, , boxes, instructions] = sizes.map((size) => {
    const stream = new Reader(glyf.data, at, at + size);
    at += size;
    return stream;
  });
  const explicitBox = boxes.slice(4 * Math.floor((numGlyphs + 31) / 32));

  const result = [];
  for (let i = 0; i < numGlyphs; i++) {
    const contourCount = counts.i16();
    const hasBox = (explicitBox[i >> 3] & (0x80 >> (i & 7))) !== 0;
    if (contourCount === 0) {
      if (hasBox) {
        throw new Error(`woff2: glyph ${i} is empty but has a bounding box`);
      }
      result.push({ contours: [], xMin: 0 });
      continue;
    }
    if (contourCount < 0) {
      throw new Error(`woff2: glyph ${i} is a composite, which is not supported`);
    }

    const pointCounts = Array.from({ length: contourCount }, () => points.u255());
    let x = 0;
    let y = 0;
    const contours = pointCounts.map((count) =>
      Array.from({ length: count }, () => {
        const flag = flags.u8();
        const [dx, dy] = triplet(flag & 0x7f, glyphs);
        x += dx;
        y += dy;
        return { x, y, onCurve: !(flag >> 7) };
      }),
    );
    instructions.take(glyphs.u255());
    let xMin = Math.min(...contours.flat().map((point) => point.x));
    if (hasBox) {
      xMin = boxes.i16();
      boxes.take(6);
    }
    result.push({ contours, xMin });
  }
  return result;
}

/** Each glyph's advance width and left side bearing, from an untransformed hmtx, hhea and maxp. */
export function readHorizontalMetrics(tables, glyphs) {
  const metricCount = new Reader(tables.get('hhea').data, 34).u16();
  const glyphCount = new Reader(tables.get('maxp').data, 4).u16();
  if (glyphCount !== glyphs.length) {
    throw new Error('font: maxp and glyf count different glyphs');
  }
  const hmtx = tables.get('hmtx');
  if (hmtx.transformed) {
    throw new Error('woff2: a transformed hmtx table is not supported');
  }
  const metrics = new Reader(hmtx.data);
  const result = [];
  for (let i = 0; i < glyphCount; i++) {
    const advance = i < metricCount ? metrics.u16() : result[metricCount - 1].advance;
    result.push({ advance, lsb: metrics.i16() });
  }
  return result;
}
