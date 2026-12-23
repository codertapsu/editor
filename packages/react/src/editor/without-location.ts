import { bareType, fileType } from './file-types.js';

/** A picture's bytes, as a File is made of them. */
type Bytes = Uint8Array<ArrayBuffer>;

/**
 * A container read, and what came of it: its bytes, and whether anything
 * was taken out of them. `read` holds where the Exif headers it cleaned are,
 * when a look through its bytes would misread them: a HEIF picture's Exif
 * item may be stored in several parts, not one after another.
 */
interface Cleaned {
  bytes: Bytes;
  changed: boolean;
  read?: ReadonlySet<number>;
}

/** The bytes of `text`, a character each: a signature, a chunk's name, a namespace. */
const bytesOf = (text: string): Uint8Array => Uint8Array.from(text, (character) => character.charCodeAt(0));

// The header of an Exif structure (a JPEG's APP1 segment, a HEIF photo's
// Exif item, some WebP and PNG writers' too): "Exif", a zero, and a byte
// that should be another.
const EXIF_HEADER = bytesOf('Exif\0');
// The application segments a JPEG keeps besides its Exif, by their marker
// and the header their data starts with: JFIF's (APP0), which says how its
// pixels are laid out; an ICC profile (APP2, in one part or several), its
// colours; and Adobe's (APP14), whose colour transform a CMYK or YCCK
// picture is decoded by. Any other goes, whatever it holds: XMP, Photoshop's
// resources (APP13, IPTC), the index of the pictures after the first (MPF),
// and what a maker or a program writes in a segment of its own, which may
// say where a picture was taken as no look finds it (a thermal camera's GPS
// record, its latitude a binary number).
const JPEG_SEGMENTS: readonly (readonly [marker: number, header: Uint8Array])[] = [
  [0xe0, bytesOf('JFIF\0')],
  [0xe2, bytesOf('ICC_PROFILE\0')],
  [0xee, bytesOf('Adobe')],
];
// The eight bytes every PNG file starts with.
const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// The keywords of the PNG text chunks that hold metadata: XMP, and the
// profiles ImageMagick writes out as hex (Exif, IPTC, XMP, Photoshop's
// resources, a JPEG's APP1), which no eXIf chunk shows. In lower case.
const METADATA_KEYWORDS: ReadonlySet<string> = new Set([
  'xml:com.adobe.xmp',
  'raw profile type exif',
  'raw profile type iptc',
  'raw profile type xmp',
  'raw profile type 8bim',
  'raw profile type app1',
]);
// What no picture the editor cleaned may still hold anywhere: XMP (its
// packet's wrapper, its PNG keyword, its location's properties, and the
// namespaces of Exif, Photoshop and IPTC, which hold where a picture was
// taken whatever prefix a writer gives them), Photoshop's resources (IPTC:
// a city, a country), and a TIFF directory's entry that points to a GPS
// directory (its tag, 0x8825, its type, a LONG or an IFD, and a count of
// one), in either byte order: wherever it is, in a directory the reads
// below do not walk (the Exif one) or a structure they do not read as one,
// it says that a GPS directory is there.
const STRAY_MARKERS: readonly Uint8Array[] = [
  ...[
    'adobe:ns:meta/',
    'exif:GPS',
    'http://ns.adobe.com/xap/1.0/',
    'http://ns.adobe.com/xmp/extension/',
    'http://ns.adobe.com/exif/1.0/',
    'http://ns.adobe.com/photoshop/1.0/',
    'http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/',
    'http://iptc.org/std/Iptc4xmpExt/2008-02-29/',
    'XML:com.adobe.xmp',
    'Photoshop 3.0',
  ].map(bytesOf),
  ...[4, 13].flatMap((type) => [
    Uint8Array.from([0x88, 0x25, 0, type, 0, 0, 0, 1]),
    Uint8Array.from([0x25, 0x88, type, 0, 1, 0, 0, 0]),
  ]),
];
// The keyword ImageMagick's raw profiles start with.
const RAW_PROFILE = bytesOf('Raw profile type ');
// The kinds of pattern strayLocation looks for, a bit each: a marker
// (STRAY_MARKERS), a raw profile's keyword, an Exif header.
const MARKER = 1;
const PROFILE = 2;
const HEADER = 4;
// The signatures of the formats that hold no metadata, so nothing that may
// say where a picture was taken: a BMP and an ICO. A picture in one goes as
// it is, as long as nothing in its bytes says otherwise (strayLocation);
// one in any other container the editor does not read fails closed.
const NO_METADATA: readonly Uint8Array[] = [bytesOf('BM'), Uint8Array.from([0, 0, 1, 0])];
// How much work reading one picture may take, in steps: a segment, a chunk
// or a box read, a HEIF item or brand, a TIFF directory or one of its
// entries walked, an Exif header or a raw profile looked at, a KB zeroed,
// moved or gathered. Far more than any picture needs; a file made to keep
// the reads busy (thousands of Exif headers sending the walk to one
// directory of thousands of entries, one large value zeroed again for each
// of hundreds of entries) runs out of it, and fails closed, well within a
// second.
const WORK = 1 << 18;
// The brands of a HEIF file whose pictures are items, as a photo's are:
// the structural ones (mif1, mif2), and those of a still HEVC, AV1 or AVC
// picture. A file of none of them, an MP4 or QuickTime video say, with
// where it was filmed, is no picture the editor reads.
const HEIF_BRANDS: ReadonlySet<string> = new Set(['mif1', 'mif2', 'heic', 'heix', 'heim', 'heis', 'avif', 'avci']);
// The boxes a HEIF picture keeps at its top level: its file type, its
// metadata (where its items are, and what they are) and its media data. Any
// other is blanked in place: a motion photo's video (mpvd), a maker's data
// (Samsung's sefd, which may hold the phone's country), free space and
// whatever was left in it.
const HEIF_BOXES: ReadonlySet<string> = new Set(['ftyp', 'meta', 'mdat']);
// The chunks a WebP keeps: its extended header, its picture (lossy, its
// alpha, or lossless), its animation and its frames, its ICC profile, and
// its Exif, cleaned. Any other goes: its XMP, and a chunk of a name the
// format does not have, which a writer may keep anything in.
const WEBP_CHUNKS: ReadonlySet<string> = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP', 'EXIF']);
// The application extensions a GIF keeps, by their name and version: how
// often it plays, and its colours (an ICC profile). Any other goes: XMP
// ("XMP DataXMP"), and what a program writes for itself.
const GIF_APPLICATIONS: ReadonlySet<string> = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0', 'ICCRGBG1012']);
// The chunks a WebP animation's frame keeps, after the frame's own header
// (FRAME_HEADER bytes): its alpha and its picture. Any other is zeroed in
// place, as the frame's size says where the next one is.
const FRAME_CHUNKS: ReadonlySet<string> = new Set(['ALPH', 'VP8 ', 'VP8L']);
// What a frame of a WebP animation starts with: where it is, its size, how
// long it shows and how it is drawn, in 16 bytes.
const FRAME_HEADER = 16;
// The most extents the items of a HEIF picture may have, all together: a
// tiled photo has one an item, a few hundred at most. An extent may take no
// byte of the file to say, so their number alone bounds the read.
const EXTENTS = 4096;
// The size of one value of each TIFF type, by its number: BYTE, ASCII,
// SHORT, LONG, RATIONAL, SBYTE, UNDEFINED, SSHORT, SLONG, SRATIONAL, FLOAT,
// DOUBLE, and IFD (13), an offset.
const TYPE_SIZES: readonly number[] = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
// The tag that points to the GPS directory: where a photo was taken, its
// height, the time by the satellites, the map's datum, the place's name.
const GPS_POINTER = 0x8825;
// The tags of a TIFF directory that say where a picture was taken, or may:
// the GPS directory's pointer, and XMP (700), IPTC (33723) and Photoshop's
// resources (34377) held as values, as a TIFF file has them.
const LOCATION_TAGS: ReadonlySet<number> = new Set([GPS_POINTER, 0x02bc, 0x83bb, 0x8649]);
// The CRC-32 table every PNG chunk's checksum is made with, made once.
let crcTable: Uint32Array | null = null;
// What finds what strayLocation looks for, made the first time it looks.
let automaton: Automaton | null = null;

/** Stops the read where a container is not as its format has it, or points outside itself: it cannot be read. */
function need(holds: boolean): asserts holds {
  if (!holds) {
    throw new RangeError('This picture cannot be read.');
  }
}

/** The work left for reading one picture, in steps (WORK). */
interface Work {
  left: number;
}

/** Takes `steps` from the work left, and stops the read (`need`) once it ran out. */
function spend(work: Work, steps: number): void {
  work.left -= steps;
  need(work.left >= 0);
}

/** The steps `length` bytes zeroed or moved take: one for each whole KB, and one for the call. */
const stepsFor = (length: number): number => 1 + (Math.max(0, length) >> 10);

/** `bytes` from `start` to `end` zeroed; whether any was not: whether that took anything out. */
function zeroed(bytes: Uint8Array, start: number, end: number): boolean {
  const part = bytes.subarray(start, end);
  const held = part.some((byte) => byte !== 0);
  part.fill(0);

  return held;
}

/** `length` bytes of `bytes` from `start` as text, a character each. */
function text(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

/** Whether `bytes` hold `pattern` at `at`. */
function holds(bytes: Uint8Array, at: number, pattern: Uint8Array): boolean {
  return at + pattern.length <= bytes.length && pattern.every((byte, index) => bytes[at + index] === byte);
}

/**
 * What finds every pattern strayLocation looks for in one pass over a
 * picture's bytes, each byte looked at once, whatever the bytes are (Aho
 * and Corasick's automaton): from each state, `next[state * 256 + byte]`
 * is the state after `byte`, and `ends[state]` the kinds of pattern that
 * end there (MARKER, PROFILE, HEADER), through the shorter ones it holds
 * too. Looked for one at a time, the patterns would take a file made of
 * their first bytes (20 MB of "h") seconds; this takes as long for any
 * file of its size.
 */
interface Automaton {
  next: Uint16Array;
  ends: Uint8Array;
}

/** The automaton that finds `patterns`, each of its kind (a bit). */
function automatonOf(patterns: readonly (readonly [pattern: Uint8Array, kind: number])[]): Automaton {
  // The patterns' tree: each state's children by their byte, and the kinds that end at it.
  const children: Map<number, number>[] = [new Map()];
  const kinds: number[] = [0];
  for (const [pattern, kind] of patterns) {
    let state = 0;
    for (const byte of pattern) {
      let child = children[state]?.get(byte);
      if (child === undefined) {
        child = children.length;
        children.push(new Map());
        kinds.push(0);
        children[state]?.set(byte, child);
      }
      state = child;
    }
    kinds[state] = (kinds[state] ?? 0) | kind;
  }
  const next = new Uint16Array(children.length * 256);
  const ends = Uint8Array.from(kinds);
  // Where each state goes when its next byte has no child: the state of the
  // longest end of its bytes that starts a pattern. Known, breadth first
  // (the queue grows as it is gone through), before its children need it.
  const fallback = new Uint16Array(children.length);
  const queue = [0];
  for (const state of queue) {
    const back = fallback[state] ?? 0;
    ends[state] = (ends[state] ?? 0) | (ends[back] ?? 0);
    for (let byte = 0; byte < 256; byte += 1) {
      const child = children[state]?.get(byte);
      const after = state === 0 ? 0 : (next[back * 256 + byte] ?? 0);
      if (child === undefined) {
        next[state * 256 + byte] = after;
      } else {
        next[state * 256 + byte] = child;
        fallback[child] = after;
        queue.push(child);
      }
    }
  }

  return { next, ends };
}

/** The parts of `bytes` kept, one after another. */
function joined(bytes: Uint8Array, kept: readonly (readonly [number, number])[]): Bytes {
  const out = new Uint8Array(kept.reduce((total, [from, to]) => total + to - from, 0));
  let at = 0;
  for (const [from, to] of kept) {
    out.set(bytes.subarray(from, to), at);
    at += to - from;
  }

  return out;
}

/**
 * Takes where a picture was taken out of the TIFF structure in `bytes` from
 * `start` to `end` (an Exif structure, or a TIFF file), in either byte
 * order, in place. Each directory of its chain (IFD0, then IFD1, its
 * thumbnail's, or a TIFF file's next page) loses its LOCATION_TAGS: the
 * entries after one move up, its count with them, the next directory's
 * offset too, and the 12 bytes freed at its end are zeroed. What they held
 * is zeroed: the GPS directory, and each of its values held outside it (the
 * latitude, the longitude, the height and the time, each RATIONALs; the
 * map's datum; how the place was found and its area's name), as `count`
 * values of their type's size at their offset; and XMP, IPTC or Photoshop's
 * resources held as a value. Nothing else moves: the picture's Orientation,
 * and every other tag, stay as they were, so a photo sent as it is still
 * shows the right way up.
 *
 * Whether there was any: with `change` false, nothing is touched, and only
 * that is said. Stops the read (`need`) where the structure is not as TIFF
 * has it: an offset outside it, a type it has no size for, a value of one
 * of those tags inside the directory that holds it, a chain that loops or
 * runs past 64 directories; and once `work` ran out (WORK), each directory,
 * each entry and each zeroing taking from it.
 */
function dropLocation(bytes: Uint8Array, start: number, end: number, work: Work, change = true): boolean {
  need(start <= end && end <= bytes.length);
  // Every read past the structure's end throws, as it should.
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, end - start);
  const order = view.getUint16(0);
  need(order === 0x4949 || order === 0x4d4d);
  const little = order === 0x4949;
  need(view.getUint16(2, little) === 42);
  const short = (at: number) => view.getUint16(at, little);
  const long = (at: number) => view.getUint32(at, little);
  let found = false;
  const seen = new Set<number>();
  for (let directory = long(4); directory !== 0;) {
    // One seen before (a loop), or more of them than any picture has.
    need(!seen.has(directory) && seen.size < 64);
    seen.add(directory);
    spend(work, 1);
    let count = short(directory);
    // Where this directory ends: its entries, then the next one's offset.
    const tail = () => directory + 2 + count * 12 + 4;
    // Whether `from` to `to` is in the structure, and apart from this directory.
    const apart = (from: number, to: number) => to <= view.byteLength && (to <= directory || from >= tail());
    // The value of the entry at `entry` zeroed, where it is held outside the entry (over four bytes).
    const zero = (entry: number) => {
      const size = TYPE_SIZES[short(entry + 2)] ?? 0;
      need(size > 0);
      const length = size * long(entry + 4);
      if (length > 4) {
        const value = long(entry + 8);
        need(apart(value, value + length));
        spend(work, stepsFor(length));
        bytes.fill(0, start + value, start + value + length);
      }
    };
    for (let index = 0; index < count;) {
      spend(work, 1);
      const entry = directory + 2 + index * 12;
      const tag = short(entry);
      if (!LOCATION_TAGS.has(tag)) {
        index += 1;
        continue;
      }
      if (!change) {
        return true;
      }
      found = true;
      need(tail() <= view.byteLength);
      if (tag === GPS_POINTER) {
        const gps = long(entry + 8);
        const gpsEnd = gps + 2 + short(gps) * 12 + 4;
        need(apart(gps, gpsEnd));
        for (let at = gps + 2; at < gpsEnd - 4; at += 12) {
          spend(work, 1);
          zero(at);
        }
        bytes.fill(0, start + gps, start + gpsEnd);
      } else {
        zero(entry);
      }
      spend(work, stepsFor(tail() - entry));
      bytes.copyWithin(start + entry, start + entry + 12, start + tail());
      bytes.fill(0, start + tail() - 12, start + tail());
      count -= 1;
      view.setUint16(directory, count, little);
    }
    directory = long(directory + 2 + count * 12);
  }

  return found;
}

/**
 * A JPEG without where it was taken. Its segments are read from the start,
 * and through each scan's entropy-coded data (where 0xFF 0x00 is a 0xFF
 * byte, and 0xFF 0xD0 to 0xD7 restart markers) to the marker after it: a
 * progressive JPEG has more scans and tables before its end (EOI). Its Exif
 * loses what says where it was taken (`dropLocation`); of its other
 * application segments, only those that show it stay (JPEG_SEGMENTS), so
 * that its XMP, its Photoshop resources (APP13, with IPTC's city, region
 * and country), its multi-picture index (MPF) and any segment a maker or a
 * program wrote go; and the file ends at the first picture's end: the
 * pictures after it (a depth map, an HDR gain map, a second photo with its
 * own Exif) and a motion photo's video go with it. An embedded thumbnail is
 * part of the Exif segment, and is skipped with it.
 */
function cleanJpeg(bytes: Bytes, work: Work): Cleaned {
  need(bytes[0] === 0xff && bytes[1] === 0xd8);
  const kept: [number, number][] = [[0, 2]];
  let changed = false;
  for (let at = 2; ;) {
    need(bytes[at] === 0xff);
    spend(work, 1);
    // Bytes that fill the space before a marker.
    let marker = at + 1;
    while (bytes[marker] === 0xff) {
      marker += 1;
    }
    const code = bytes[marker] ?? 0;
    if (code === 0xd9) {
      kept.push([at, marker + 1]);
      changed ||= marker + 1 < bytes.length;
      break;
    }
    if (code === 0x01 || (code >= 0xd0 && code <= 0xd7)) {
      // A marker that stands alone, with no length.
      kept.push([at, marker + 1]);
      at = marker + 1;
      continue;
    }
    // A picture's start, or a byte no marker has, where a segment should be.
    need(code !== 0xd8 && code !== 0x00);
    const data = marker + 3;
    const end = marker + 1 + (((bytes[marker + 1] ?? 0) << 8) | (bytes[marker + 2] ?? 0));
    need(end >= data && end <= bytes.length);
    if (code === 0xe1 && holds(bytes, data, EXIF_HEADER)) {
      changed = dropLocation(bytes, data + 6, end, work) || changed;
      kept.push([at, end]);
    } else if (
      code >= 0xe0 &&
      code <= 0xef &&
      !JPEG_SEGMENTS.some(([known, header]) => code === known && holds(bytes, data, header))
    ) {
      changed = true;
    } else {
      kept.push([at, end]);
    }
    at = end;
    if (code === 0xda) {
      let next = at;
      for (;;) {
        next = bytes.indexOf(0xff, next);
        const after = next < 0 ? undefined : bytes[next + 1];
        if (after === undefined) {
          // No marker after it: the picture runs to the file's end.
          next = bytes.length;
          break;
        }
        if (after !== 0x00 && after !== 0xff && (after < 0xd0 || after > 0xd7)) {
          break;
        }
        next += after === 0xff ? 1 : 2;
      }
      kept.push([at, next]);
      if (next === bytes.length) {
        break;
      }
      at = next;
    }
  }

  return { bytes: changed ? joined(bytes, kept) : bytes, changed };
}

/** The CRC-32 of `bytes` from `from` to `to`, as a PNG chunk's checksum has it. */
function crc32(bytes: Uint8Array, from: number, to: number): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, byte) => {
    let crc = byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }

    return crc >>> 0;
  });
  let crc = 0xffffffff;
  for (let at = from; at < to; at += 1) {
    crc = (crcTable[(crc ^ (bytes[at] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * A PNG without where it was taken. Each chunk is read, before its image
 * data and after it: its eXIf chunk loses what says where it was taken
 * (`dropLocation`; after the Exif header some writers put first), with a
 * new checksum; the text chunks that hold XMP, or a raw profile
 * (METADATA_KEYWORDS), go; and the file ends at its last chunk (IEND).
 */
function cleanPng(bytes: Bytes, work: Work): Cleaned {
  need(holds(bytes, 0, PNG_SIGNATURE));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept: [number, number][] = [[0, PNG_SIGNATURE.length]];
  let changed = false;
  for (let at = PNG_SIGNATURE.length; ;) {
    spend(work, 1);
    const length = view.getUint32(at);
    const name = text(bytes, at + 4, 4);
    const data = at + 8;
    const end = data + length + 4;
    need(end <= bytes.length);
    if (name === 'eXIf') {
      if (dropLocation(bytes, holds(bytes, data, EXIF_HEADER) ? data + 6 : data, data + length, work)) {
        view.setUint32(data + length, crc32(bytes, at + 4, data + length));
        changed = true;
      }
      kept.push([at, end]);
    } else if (
      (name === 'tEXt' || name === 'zTXt' || name === 'iTXt') &&
      METADATA_KEYWORDS.has(text(bytes, data, Math.min(length, 80)).split('\0')[0]?.toLowerCase() ?? '')
    ) {
      changed = true;
    } else {
      kept.push([at, end]);
    }
    at = end;
    if (name === 'IEND') {
      changed ||= at < bytes.length;
      break;
    }
  }

  return { bytes: changed ? joined(bytes, kept) : bytes, changed };
}

/**
 * The frame of a WebP animation whose chunks run from `from` to `to`, after
 * its header, with the data of each but its alpha and its picture
 * (FRAME_CHUNKS) zeroed in place; whether any held anything.
 */
function blankFrame(bytes: Bytes, view: DataView, from: number, to: number, work: Work): boolean {
  let changed = false;
  for (let at = from; at < to;) {
    need(at + 8 <= to);
    spend(work, 1);
    const size = view.getUint32(at + 4, true);
    const end = at + 8 + size + (size % 2);
    need(end <= to);
    if (!FRAME_CHUNKS.has(text(bytes, at, 4))) {
      spend(work, stepsFor(size));
      changed = zeroed(bytes, at + 8, at + 8 + size) || changed;
    }
    at = end;
  }

  return changed;
}

/**
 * A WebP without where it was taken: of its chunks, only those that show it
 * stay (WEBP_CHUNKS), its EXIF chunk without what says where it was taken
 * (`dropLocation`), so that its XMP goes, with the flag that said it was
 * there (VP8X), and so does a chunk of any name the format does not have;
 * in an animation's frames, only their alpha and their pictures keep their
 * data (blankFrame); and the file ends at the end of its RIFF, whose size
 * is made right.
 */
function cleanWebp(bytes: Bytes, work: Work): Cleaned {
  need(text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Its RIFF: "WEBP", then a chunk at least, and no longer than the file.
  const riffEnd = 8 + view.getUint32(4, true);
  need(riffEnd >= 20 && riffEnd <= bytes.length);
  const kept: [number, number][] = [[0, 12]];
  let changed = riffEnd < bytes.length;
  let xmpGone = false;
  for (let at = 12; at < riffEnd;) {
    need(at + 8 <= riffEnd);
    spend(work, 1);
    const name = text(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    const data = at + 8;
    const end = data + size + (size % 2);
    need(end <= riffEnd);
    if (!WEBP_CHUNKS.has(name)) {
      xmpGone ||= name === 'XMP ';
      changed = true;
    } else {
      if (name === 'EXIF') {
        // Some write the Exif header JPEG's segment has before it.
        changed = dropLocation(bytes, holds(bytes, data, EXIF_HEADER) ? data + 6 : data, data + size, work) || changed;
      } else if (name === 'ANMF') {
        need(size >= FRAME_HEADER);
        changed = blankFrame(bytes, view, data + FRAME_HEADER, data + size, work) || changed;
      }
      kept.push([at, end]);
    }
    at = end;
  }
  if (!changed) {
    return { bytes, changed };
  }
  const out = joined(bytes, kept);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  // The extended header is the first chunk, its flags its first byte.
  if (xmpGone && text(out, 12, 4) === 'VP8X') {
    out[20] = (out[20] ?? 0) & ~0x04;
  }

  return { bytes: out, changed };
}

/** Where a GIF's data ends: blocks of up to 255 bytes, each after its length, up to an empty one, or the file's end. */
function afterBlocks(bytes: Uint8Array, from: number): number {
  let at = from;
  while (at < bytes.length) {
    const length = bytes[at] ?? 0;
    at += length + 1;
    if (length === 0) {
      return at;
    }
  }

  return bytes.length;
}

/**
 * A GIF without where it was made: of its extensions it keeps those that
 * show it, how long a frame stays and text over it, how often it plays
 * and its colours (GIF_APPLICATIONS). Any other goes, XMP and comments among
 * them, and so does whatever follows its end. Its frames are the same bytes,
 * so it moves as it did. One cut off keeps what there is of its last frame,
 * as a browser shows it.
 */
function cleanGif(bytes: Bytes): Cleaned {
  /** How long a table of colours is, as the byte before it says: three bytes a colour. */
  const colours = (packed = 0) => ((packed & 0x80) === 0 ? 0 : 3 * 2 ** ((packed & 7) + 1));
  let at = 13 + colours(bytes[10]);
  need(at < bytes.length);
  const kept: [number, number][] = [[0, at]];
  while (at < bytes.length) {
    if (bytes[at] === 0x3b) {
      kept.push([at, at + 1]);
      break;
    }
    const frame = bytes[at] === 0x2c;
    need(frame || bytes[at] === 0x21);
    const label = bytes[at + 1];
    // A frame's data comes after where it is, its own colours, and how its pixels are coded.
    const end = afterBlocks(bytes, frame ? at + 11 + colours(bytes[at + 9]) : at + 2);
    if (
      frame ||
      label === 0xf9 ||
      label === 0x01 ||
      (label === 0xff && GIF_APPLICATIONS.has(text(bytes, at + 3, 11)))
    ) {
      kept.push([at, end]);
    }
    at = end;
  }
  const out = joined(bytes, kept);

  return { bytes: out, changed: out.length !== bytes.length };
}

/** A box of a HEIF file: its type, and where it starts, where its contents do, and where it ends. */
interface Box {
  type: string;
  at: number;
  start: number;
  end: number;
}

/** The boxes in `bytes` from `from` to `to`, one after another, a step of `work` each; a size of 0 runs to `to`. */
function boxesIn(bytes: Uint8Array, view: DataView, from: number, to: number, work: Work): Box[] {
  const boxes: Box[] = [];
  for (let at = from; at < to;) {
    need(at + 8 <= to);
    spend(work, 1);
    let size = view.getUint32(at);
    let start = at + 8;
    if (size === 1) {
      // A size in eight bytes: under 4 GB, as any picture is.
      need(view.getUint32(at + 8) === 0);
      size = view.getUint32(at + 12);
      start += 8;
    } else if (size === 0) {
      size = to - at;
    }
    need(at + size >= start && at + size <= to);
    boxes.push({ type: text(bytes, at + 4, 4), at, start, end: at + size });
    at += size;
  }

  return boxes;
}

/**
 * A HEIF picture (HEIC, and AVIF, whose container it is) without where it
 * was taken, in place: its items are found by their information (iinf) and
 * where they are (iloc), in the file (construction method 0) or in its own
 * data (idat, method 1), from a base offset, in one extent or several. An
 * Exif item loses what says where it was taken (`dropLocation`), gathered
 * from its extents and put back; an XMP item (a "mime" item of
 * "application/rdf+xml") is zeroed, since the file fixes where everything
 * is. Every box at its top level but those that show it (HEIF_BOXES) is
 * blanked so too, made free space of zeros: a motion photo's video goes,
 * and so does a maker's data. Any other way an item may be built, or
 * stored, cannot be read here; nor can a file of no picture's brand
 * (HEIF_BRANDS), one with a track (a sequence of pictures, a video), or a
 * picture in the short form (mini: its picture and its metadata in one box).
 */
function cleanHeif(bytes: Bytes, work: Work): Cleaned {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const top = boxesIn(bytes, view, 0, bytes.length, work);
  const ftyp = top[0];
  need(ftyp?.type === 'ftyp');
  // Its brands: the major one, then, after the minor version, each it is compatible with.
  let image = HEIF_BRANDS.has(text(bytes, ftyp.start, 4));
  for (let at = ftyp.start + 8; at + 4 <= ftyp.end && !image; at += 4) {
    spend(work, 1);
    image = HEIF_BRANDS.has(text(bytes, at, 4));
  }
  need(image);
  // A track (moov), a sequence's of pictures or a video's, has metadata of its own, which no read here looks at.
  // A picture in the short form (mini, of the mif3 brand) has its picture and its metadata in that one box,
  // with no meta: none of it is read here either, and blanked as any other box is, it would go as a picture
  // of nothing.
  need(!top.some((box) => box.type === 'moov' || box.type === 'mini'));
  let changed = false;
  for (const box of top) {
    if (!HEIF_BOXES.has(box.type)) {
      spend(work, stepsFor(box.end - box.start));
      bytes.set(bytesOf('free'), box.at + 4);
      // Free space of zeros already, as one this blanked is: nothing to take out.
      changed = zeroed(bytes, box.start, box.end) || box.type !== 'free' || changed;
    }
  }
  const meta = top.find((box) => box.type === 'meta');
  // A full box: its version and flags first.
  const inMeta = meta ? boxesIn(bytes, view, meta.start + 4, meta.end, work) : [];
  const child = (type: string) => inMeta.find((box) => box.type === type);
  const iinf = child('iinf');
  const exif = new Set<number>();
  const xmp = new Set<number>();
  if (iinf) {
    const entries = iinf.start + 4 + (bytes[iinf.start] === 0 ? 2 : 4);
    for (const infe of boxesIn(bytes, view, entries, iinf.end, work)) {
      const version = bytes[infe.start];
      if (infe.type !== 'infe') {
        continue;
      }
      need(version === 2 || version === 3);
      const id = version === 2 ? view.getUint16(infe.start + 4) : view.getUint32(infe.start + 4);
      const typeAt = infe.start + (version === 2 ? 8 : 10);
      const itemType = text(bytes, typeAt, 4);
      // Its name, then, for a "mime" item, its content type: each ends with a zero.
      const [, contentType] = text(bytes, typeAt + 4, infe.end - typeAt - 4).split('\0');
      if (itemType === 'Exif') {
        exif.add(id);
      } else if (itemType === 'mime' && bareType(contentType ?? '') === 'application/rdf+xml') {
        xmp.add(id);
      }
    }
  }
  if (exif.size === 0 && xmp.size === 0) {
    return { bytes, changed };
  }
  const iloc = child('iloc');
  const idat = child('idat');
  need(iloc !== undefined);
  const version = bytes[iloc.start] ?? 0;
  need(version <= 2);
  let at = iloc.start + 4;
  // A number of `size` bytes (2, 4 or 8; 0 for none) where the read is, in
  // the box, which moves past it.
  const read = (size: number): number => {
    need(at + size <= iloc.end);
    let value = 0;
    if (size === 2) {
      value = view.getUint16(at);
    } else if (size === 4) {
      value = view.getUint32(at);
    } else if (size === 8) {
      // Under 4 GB, as anything in a picture is.
      need(view.getUint32(at) === 0);
      value = view.getUint32(at + 4);
    } else {
      need(size === 0);
    }
    at += size;

    return value;
  };
  // The sizes of the offsets, the lengths, the base offset and the extents' index: 0, 4 or 8 bytes each.
  const sizes = read(2);
  const [offsetSize, lengthSize, baseSize, indexSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, sizes & 15];
  need([offsetSize, lengthSize, baseSize, version > 0 ? indexSize : 0].every((size) => size !== 2));
  // Where in the file the Exif headers read are.
  const headers = new Set<number>();
  // The extents still to be read, of the most the items may have.
  let extentsLeft = EXTENTS;
  for (let items = read(version < 2 ? 2 : 4); items > 0; items -= 1) {
    spend(work, 1);
    const id = read(version < 2 ? 2 : 4);
    const method = version > 0 ? read(2) & 15 : 0;
    const reference = read(2);
    const base = read(baseSize);
    const extents: [number, number][] = [];
    for (let count = read(2); count > 0; count -= 1) {
      extentsLeft -= 1;
      need(extentsLeft >= 0);
      if (version > 0) {
        read(indexSize);
      }
      extents.push([read(offsetSize), read(lengthSize)]);
    }
    if (!exif.has(id) && !xmp.has(id)) {
      continue;
    }
    // In this file, at its offset in it, or in the item data box.
    need(reference === 0 && extents.length > 0 && (method === 0 || (method === 1 && idat !== undefined)));
    const origin = method === 0 ? 0 : (idat?.start ?? 0);
    const limit = method === 0 ? bytes.length : (idat?.end ?? 0);
    const ranges = extents.map(([offset, length]): [number, number] => {
      const from = origin + base + offset;
      need(length > 0 && from + length <= limit);

      return [from, from + length];
    });
    spend(work, stepsFor(ranges.reduce((total, [from, to]) => total + to - from, 0)));
    if (xmp.has(id)) {
      for (const [from, to] of ranges) {
        bytes.fill(0, from, to);
      }
      changed = true;
      continue;
    }
    const data = joined(bytes, ranges);
    need(data.length >= 4);
    // Where its TIFF structure starts: after the four bytes that say so, past "Exif" and two zeros.
    const tiff = 4 + new DataView(data.buffer).getUint32(0);
    if (dropLocation(data, tiff, data.length, work)) {
      let from = 0;
      for (const [start, end] of ranges) {
        bytes.set(data.subarray(from, from + end - start), start);
        from += end - start;
      }
      changed = true;
    }
    // Its Exif header, in the file: in the extent that holds it.
    let header = tiff - 6;
    for (const [start, end] of ranges) {
      if (header >= 0 && header < end - start) {
        headers.add(start + header);
      }
      header -= end - start;
    }
  }

  return { bytes, changed, read: headers };
}

/** A TIFF picture without where it was taken: the file is a TIFF structure, each page a directory of its chain. */
const cleanTiff = (bytes: Bytes, work: Work): Cleaned => ({
  bytes,
  changed: dropLocation(bytes, 0, bytes.length, work),
});

/** A picture with no metadata to read (NO_METADATA), as it is. */
const keep = (bytes: Bytes): Cleaned => ({ bytes, changed: false });

/**
 * What reads a picture of the container its bytes start as, if the editor
 * reads it, by what it is, whatever its type says: a JPEG, a PNG, a WebP,
 * a HEIF picture (HEIC, AVIF), a GIF or a classic TIFF; or what keeps a picture
 * with no metadata (NO_METADATA) as it is. Null for any other: a JPEG XL, a
 * BigTIFF, a JPEG 2000, whose metadata may be compressed or laid out where
 * no read looks.
 */
function cleanerOf(bytes: Uint8Array): ((bytes: Bytes, work: Work) => Cleaned) | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return cleanJpeg;
  }
  if (holds(bytes, 0, PNG_SIGNATURE)) {
    return cleanPng;
  }
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') {
    return cleanWebp;
  }
  if (text(bytes, 4, 4) === 'ftyp') {
    return cleanHeif;
  }
  if (['GIF87a', 'GIF89a'].includes(text(bytes, 0, 6))) {
    return cleanGif;
  }

  if (['II*\0', 'MM\0*'].includes(text(bytes, 0, 4))) {
    return cleanTiff;
  }

  return NO_METADATA.some((signature) => holds(bytes, 0, signature)) ? keep : null;
}

/**
 * Whether a picture the editor cleaned still holds anything that may say
 * where it was taken, somewhere the reads above do not look (a comment, an
 * unknown segment or chunk, a thumbnail's own Exif): XMP, Photoshop's
 * resources, a raw profile of a kind a PNG loses, or an Exif header whose
 * TIFF structure still has what says where, or cannot be read. The headers
 * the cleaner read itself (`read`) are not looked at again. One pass
 * finds them all (Automaton), in a time that depends on the file's size
 * alone; each header and raw profile found, and each walk, takes from
 * `work`: once it ran out, the picture fails closed (true, or a stopped
 * read).
 */
function strayLocation(bytes: Uint8Array, work: Work, read: ReadonlySet<number> = new Set()): boolean {
  automaton ??= automatonOf([
    ...STRAY_MARKERS.map((marker) => [marker, MARKER] as const),
    [RAW_PROFILE, PROFILE],
    [EXIF_HEADER, HEADER],
  ]);
  const { next, ends } = automaton;
  let state = 0;
  for (let at = 0; at < bytes.length; at += 1) {
    state = next[(state << 8) | (bytes[at] ?? 0)] ?? 0;
    const kind = ends[state] ?? 0;
    if (kind === 0) {
      continue;
    }
    if ((kind & MARKER) !== 0) {
      return true;
    }
    if ((kind & PROFILE) !== 0) {
      spend(work, 1);
      const keyword = `raw profile type ${text(bytes, at + 1, 4).split('\0')[0] ?? ''}`;
      if (METADATA_KEYWORDS.has(keyword.toLowerCase())) {
        return true;
      }
    }
    if ((kind & HEADER) !== 0) {
      spend(work, 1);
      const header = at + 1 - EXIF_HEADER.length;
      const tiff = text(bytes, header + 6, 4);
      if (!read.has(header) && (tiff === 'II*\0' || tiff === 'MM\0*')) {
        try {
          if (dropLocation(bytes, header + 6, bytes.length, work, false)) {
            return true;
          }
        } catch {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * `file`, a JPEG, PNG, WebP, HEIF (HEIC, AVIF), GIF or TIFF picture (by its
 * bytes, whatever its type says), with its location taken out of it, in
 * place: its pixels, and the rest of its metadata (its Orientation, so
 * it still shows the right way up), untouched. For a picture that goes as
 * it is rather than encoded again (prepareImage). What goes: an Exif GPS
 * directory and every value of it, XMP, Photoshop's resources (IPTC), and
 * ImageMagick's raw profiles; a JPEG's pictures after the first (and its
 * index of them, MPF) and a motion photo's video; any part of a JPEG, a
 * HEIF picture, a WebP or a GIF that does not show it, whatever it holds
 * (JPEG_SEGMENTS, HEIF_BOXES, WEBP_CHUNKS, GIF_APPLICATIONS); and anything after a picture's
 * end. What stays: the rest of its Exif, its maker notes and its time zone
 * among them. A BMP or an ICO picture, whose formats hold no metadata
 * (NO_METADATA), goes as it is.
 *
 * `file` itself when there was nothing to take out. Null, so that it may not
 * go as it is, whenever that cannot be told: its container is one the
 * editor does not read (a JPEG XL, a BigTIFF, a JPEG 2000, a HEIF file with
 * a track or a mini box, or of no picture's brand), or not as its
 * format has it; reading it took more work than any picture needs (WORK,
 * EXTENTS); or it still holds something that may say where it was taken
 * somewhere it was not read (`strayLocation`). Whatever its bytes show or
 * not: metadata may be compressed, or laid out where no look finds it.
 * Never rejects.
 */
export async function withoutLocation(file: File): Promise<File | null> {
  try {
    const bytes: Bytes = new Uint8Array(await file.arrayBuffer());
    const work: Work = { left: WORK };
    const clean = cleanerOf(bytes);
    need(clean !== null);
    // Cleaned in place: nothing looks at the bytes as they came again.
    const cleaned = clean(bytes, work);
    need(!strayLocation(cleaned.bytes, work, cleaned.read));

    return cleaned.changed
      ? new File([cleaned.bytes], file.name, { type: fileType(file), lastModified: file.lastModified })
      : file;
  } catch {
    return null;
  }
}
