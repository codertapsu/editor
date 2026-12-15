// The parts of a font's tables the icon generator reads, as fontTools reads them: the best Unicode
// cmap, the names the GSUB ligatures spell, and a name table entry.
import { Reader } from './woff2.mjs';

// fontTools' getBestCmap order: (platform, encoding) pairs, the first present wins.
const CMAP_PREFERENCE = [
  [3, 10],
  [0, 6],
  [0, 4],
  [3, 1],
  [0, 3],
  [0, 2],
  [0, 1],
  [0, 0],
];

/** Character code to glyph index, in the order fontTools builds it (ascending codes). */
export function bestCmap(cmap) {
  const header = new Reader(cmap);
  header.take(2); // version
  const count = header.u16();
  const subtables = Array.from({ length: count }, () => ({
    platform: header.u16(),
    encoding: header.u16(),
    offset: header.u32(),
  }));
  for (const [platform, encoding] of CMAP_PREFERENCE) {
    const found = subtables.find((subtable) => subtable.platform === platform && subtable.encoding === encoding);
    if (found) {
      return readCmapSubtable(cmap, found.offset);
    }
  }
  throw new Error('cmap: no Unicode subtable');
}

function readCmapSubtable(cmap, offset) {
  const table = new Reader(cmap, offset);
  const format = table.u16();
  const map = new Map();
  if (format === 4) {
    table.take(4); // length, language
    const segments = table.u16() / 2;
    table.take(6); // searchRange, entrySelector, rangeShift
    const ends = Array.from({ length: segments }, () => table.u16());
    table.take(2); // reservedPad
    const starts = Array.from({ length: segments }, () => table.u16());
    const deltas = Array.from({ length: segments }, () => table.u16());
    const rangeOffsetsAt = table.at;
    const rangeOffsets = Array.from({ length: segments }, () => table.u16());
    // As fontTools: every segment but the last (the 0xFFFF one), glyph 0 included.
    for (let i = 0; i < segments - 1; i++) {
      for (let code = starts[i]; code <= ends[i]; code++) {
        let glyph;
        if (rangeOffsets[i] === 0) {
          glyph = (code + deltas[i]) & 0xffff;
        } else {
          const at = rangeOffsetsAt + 2 * i + rangeOffsets[i] + 2 * (code - starts[i]);
          const value = cmap.readUInt16BE(at);
          glyph = value === 0 ? 0 : (value + deltas[i]) & 0xffff;
        }
        map.set(code, glyph);
      }
    }
    return map;
  }
  if (format === 12) {
    table.take(2 + 4 + 4); // reserved, length, language
    const groups = table.u32();
    for (let i = 0; i < groups; i++) {
      const start = table.u32();
      const end = table.u32();
      const glyph = table.u32();
      for (let code = start; code <= end; code++) {
        map.set(code, glyph + code - start);
      }
    }
    return map;
  }
  throw new Error(`cmap: format ${format} is not supported`);
}

// The glyphs a coverage table lists, in fontTools' order (format 2 ranges sorted by their index).
function coverage(gsub, offset) {
  const table = new Reader(gsub, offset);
  const format = table.u16();
  const count = table.u16();
  if (format === 1) {
    return Array.from({ length: count }, () => table.u16());
  }
  if (format !== 2) {
    throw new Error(`GSUB: coverage format ${format} is not supported`);
  }
  const ranges = Array.from({ length: count }, () => ({ start: table.u16(), end: table.u16(), index: table.u16() }));
  ranges.sort((a, b) => a.index - b.index);
  return ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));
}

// A ligature substitution subtable: its first glyphs, each with its ligatures `{ glyph, components }`.
function ligatureSets(gsub, offset) {
  const table = new Reader(gsub, offset);
  if (table.u16() !== 1) {
    throw new Error('GSUB: a ligature substitution format other than 1');
  }
  const firsts = coverage(gsub, offset + table.u16());
  const setOffsets = Array.from({ length: table.u16() }, () => offset + table.u16());
  if (setOffsets.length !== firsts.length) {
    throw new Error('GSUB: coverage and ligature sets differ in length');
  }
  const sets = new Map();
  firsts.forEach((first, i) => {
    const set = new Reader(gsub, setOffsets[i]);
    const ligatureOffsets = Array.from({ length: set.u16() }, () => setOffsets[i] + set.u16());
    sets.set(
      first,
      ligatureOffsets.map((at) => {
        const ligature = new Reader(gsub, at);
        const glyph = ligature.u16();
        const count = ligature.u16();
        return { glyph, components: Array.from({ length: count - 1 }, () => ligature.u16()) };
      }),
    );
  });
  return sets;
}

/**
 * Each name the font's ligatures spell from characters the cmap maps, and the glyph it becomes: the
 * first found when walking the lookups, their subtables and ligatures in order, as fontTools does.
 */
export function ligatureNames(gsub, cmap) {
  const characterOf = new Map();
  for (const [code, glyph] of cmap) {
    characterOf.set(glyph, String.fromCodePoint(code));
  }
  const header = new Reader(gsub);
  header.take(2 + 2 + 2 + 2); // version, script list, feature list
  const lookupListAt = header.u16();
  const lookupList = new Reader(gsub, lookupListAt);
  const lookupOffsets = Array.from({ length: lookupList.u16() }, () => lookupListAt + lookupList.u16());

  const found = new Map();
  for (const lookupAt of lookupOffsets) {
    const lookup = new Reader(gsub, lookupAt);
    const type = lookup.u16();
    lookup.take(2); // lookupFlag
    const subtableOffsets = Array.from({ length: lookup.u16() }, () => lookupAt + lookup.u16());
    for (let subtableAt of subtableOffsets) {
      let subtableType = type;
      if (type === 7) {
        const extension = new Reader(gsub, subtableAt);
        extension.take(2); // format
        subtableType = extension.u16();
        subtableAt += extension.u32();
      }
      if (subtableType !== 4) {
        continue;
      }
      for (const [first, ligatures] of ligatureSets(gsub, subtableAt)) {
        for (const { glyph, components } of ligatures) {
          const letters = [first, ...components];
          if (letters.every((letter) => characterOf.has(letter))) {
            const name = letters.map((letter) => characterOf.get(letter)).join('');
            if (!found.has(name)) {
              found.set(name, glyph);
            }
          }
        }
      }
    }
  }
  return found;
}

// A name record's text, or undefined where fontTools could not decode it either.
function decodeName(platform, encoding, bytes) {
  if (platform === 0 || (platform === 3 && [0, 1, 10].includes(encoding))) {
    return bytes.length % 2 ? undefined : Buffer.from(bytes).swap16().toString('utf16le');
  }
  if (platform === 1 && encoding === 0) {
    if (bytes.some((byte) => byte > 0x7f)) {
      throw new Error('name: a Mac Roman record beyond ASCII is not supported');
    }
    return bytes.toString('latin1');
  }
  return undefined;
}

/** A name table entry as fontTools' getDebugName gives it: the English one, else the last decoded. */
export function debugName(name, nameId) {
  const header = new Reader(name);
  header.take(2); // format
  const count = header.u16();
  const storage = header.u16();
  let some;
  for (let i = 0; i < count; i++) {
    const platform = header.u16();
    const encoding = header.u16();
    const language = header.u16();
    const id = header.u16();
    const length = header.u16();
    const offset = header.u16();
    if (id !== nameId) {
      continue;
    }
    const text = decodeName(platform, encoding, name.subarray(storage + offset, storage + offset + length));
    if (text === undefined) {
      continue;
    }
    some = text;
    if ((platform === 1 && language === 0) || (platform === 3 && language === 0x409)) {
      return text;
    }
  }
  return some;
}
