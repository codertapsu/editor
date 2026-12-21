/**
 * Text folded for searching, so that "viet" finds "Việt" and "VIỆT" and "di" finds "đi", with a map
 * back to the original: a match highlights, or is replaced, exactly where it was found.
 */

/** Text folded for searching, and where in the original each of its UTF-16 units came from. */
export interface FoldedText {
  folded: string;
  /**
   * `map[i]` is the index in the original text of the code point that folded unit `i` came from.
   * One more entry, the original's length, closes it. A mark the fold drops has no entry.
   */
  map: number[];
}

export interface FindOptions {
  /**
   * Compare accents too: "viet" no longer finds "Việt", nor "di" "đi". A letter typed with
   * combining marks is still the letter typed as one character, as both are compared composed
   * (NFC), and a match takes whole letters with all their marks. False by default.
   */
  matchAccents?: boolean;
  /** Compare case too: "viet" no longer finds "Viet". False by default. */
  matchCase?: boolean;
}

/** A match, as indices into the original text: `text.slice(from, to)` is what was found. */
export interface TextMatch {
  from: number;
  to: number;
}

/** The steps a search takes: lower-casing, then NFD with the diacritical marks dropped, or NFC. */
interface Steps {
  lower: boolean;
  strip: boolean;
}

const FOLD: Steps = { lower: true, strip: true };

// The combining diacritical marks, U+0300–U+036F, and nothing else. Every Vietnamese tone and vowel
// mark is among them; marks outside the range, such as Thai vowel signs, are letters to keep.
const DIACRITICS = /[\u0300-\u036f]/g;

// A code point that is not a mark, with the marks after it; or marks with nothing before them. NFD
// reorders marks only among themselves, never across any other code point, so folding these one at
// a time gives exactly what folding the whole text at once would.
const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu;

// What NFC may compose into one code point: a cluster as above, with the few letters that compose
// with what comes before them too. Those are Hangul's vowels and final consonants (conjoining
// jamo), which make a syllable, and Kirat Rai's vowel signs E and AI (AI is two Es). NFC composes
// nothing across these clusters, so each composes on its own exactly as it would in the whole text.
const NFC_CLUSTER = /\P{M}[\p{M}\u1161-\u1175\u11a8-\u11c2\u{16d67}\u{16d68}]*|\p{M}+/gu;

/**
 * `text` with the steps taken: each code point lower-cased on its own, which has no final-sigma
 * context; then, to strip accents, NFD, the diacritical marks dropped and đ written d (and Đ, where
 * case is kept, D); else NFC, which writes a letter typed with combining marks as it is composed.
 */
function applySteps(text: string, { lower, strip }: Steps): string {
  const cased = lower ? Array.from(text, (char) => char.toLowerCase()).join('') : text;
  return strip
    ? cased.normalize('NFD').replace(DIACRITICS, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    : cased.normalize('NFC');
}

interface FoldedCluster {
  text: string;
  /**
   * For each UTF-16 unit of `text`, the offset in the cluster of the code point it came from. A
   * cluster composed to NFC is kept whole: each of its units has 0, the cluster's start.
   */
  offsets: number[];
}

function foldCluster(cluster: string, steps: Steps): FoldedCluster {
  const text = applySteps(cluster, steps);
  if (!steps.strip) {
    // NFC may compose the cluster's code points into fewer, so its units map to where it starts:
    // a match takes the whole cluster or none of it.
    return { text, offsets: new Array<number>(text.length).fill(0) };
  }

  // What each code point of the cluster folds to on its own, a code point at a time.
  const pieces: { char: string; offset: number }[] = [];
  let offset = 0;
  for (const char of cluster) {
    for (const folded of applySteps(char, steps)) {
      pieces.push({ char: folded, offset });
    }
    offset += char.length;
  }

  // NFD can put the marks of two code points in another order than theirs, so each code point the
  // cluster folds to is matched to the first piece left that is the same.
  const offsets: number[] = [];
  for (const char of text) {
    const at = pieces.findIndex((piece) => piece.char === char);
    // Always found: NFD only reorders what the code points fold to one by one.
    const piece = pieces.splice(at, 1)[0]!;
    // One entry per UTF-16 unit: both halves of a surrogate pair map to where the pair starts.
    offsets.push(...new Array<number>(char.length).fill(piece.offset));
  }
  return { text, offsets };
}

function foldWith(text: string, steps: Steps): FoldedText {
  // A text repeats few clusters (letters, a space): each is folded once.
  const clusters = new Map<string, FoldedCluster>();
  let folded = '';
  const map: number[] = [];
  for (const { 0: cluster, index } of text.matchAll(steps.strip ? CLUSTER : NFC_CLUSTER)) {
    let done = clusters.get(cluster);
    if (!done) {
      done = foldCluster(cluster, steps);
      clusters.set(cluster, done);
    }
    folded += done.text;
    for (const offset of done.offsets) {
      map.push(index + offset);
    }
  }
  map.push(text.length);
  return { folded, map };
}

/**
 * `text` folded for searching without accents or case, with a map back to it. The steps:
 *
 * 1. Lower-case each code point on its own with `toLowerCase()`. With no final-sigma context, Σ is
 *    always σ; İ becomes i and a combining dot above.
 * 2. Decompose the result (NFD): "ệ" is e, a dot below and a circumflex.
 * 3. Drop the combining diacritical marks, U+0300–U+036F. Every Vietnamese mark is among them:
 *    grave, acute, tilde, hook above, dot below, breve, circumflex and horn. Marks outside the
 *    range stay, such as Thai vowel signs.
 * 4. Write đ as d (step 1 made Đ đ).
 *
 * `folded` is what those steps make of `text`. `map[i]` is the index in `text` of the code point
 * that folded UTF-16 unit `i` came from, and `map[folded.length]` is `text.length`; a mark the
 * fold drops has no entry. So a match in `folded` maps back to an exact range of `text`.
 */
export function foldText(text: string): FoldedText {
  return foldWith(text, FOLD);
}

const codePointLength = (text: string, index: number) => ((text.codePointAt(index) ?? 0) > 0xffff ? 2 : 1);

/** The original range of the folded units `at` to `end`: every code point they came from. */
function originalRange(text: string, map: readonly number[], at: number, end: number): TextMatch {
  let from = map[at]!;
  let last = from;
  for (let index = at + 1; index < end; index++) {
    from = Math.min(from, map[index]!);
    last = Math.max(last, map[index]!);
  }
  // It ends where the next folded unit's code point starts, past the marks the fold dropped after
  // the last letter matched. A match that ends inside what one code point folds to (the i of an
  // İ whose dot is kept) takes that whole code point.
  const next = map[end]!;
  return { from, to: next > last ? next : last + codePointLength(text, last) };
}

/**
 * Every match of `query` in `text`, in order and never overlapping, as ranges of `text`. By
 * default accents and case are ignored, as foldText folds them: "viet" finds "Việt" and "VIỆT",
 * and "đi" finds "di" and "Đi". `matchCase` keeps case (Đ folds to D). `matchAccents` keeps
 * accents: the text and the query are lower-cased a code point at a time, unless `matchCase` is
 * set too, and composed (NFC), so a letter typed with combining marks matches the same letter
 * typed as one character. A match then begins and ends between whole letters, each with all its
 * marks: "e" finds no "ệ", and "q" no "q̣". A query that folds to nothing finds nothing.
 */
export function findAll(text: string, query: string, options: FindOptions = {}): TextMatch[] {
  const steps: Steps = { lower: !options.matchCase, strip: !options.matchAccents };
  const needle = applySteps(query, steps);
  if (needle.length === 0) {
    return [];
  }

  const { folded, map } = foldWith(text, steps);
  // With accents kept, each cluster is whole and all its units map to its start: a match may not
  // begin after the first of them, nor end before the last.
  const isWhole = (at: number, end: number) =>
    steps.strip || ((at === 0 || map[at - 1] !== map[at]) && map[end] !== map[end - 1]);
  const matches: TextMatch[] = [];
  let searchFrom = 0;
  let lastTo = 0;
  for (;;) {
    const at = folded.indexOf(needle, searchFrom);
    if (at === -1) {
      return matches;
    }
    if (!isWhole(at, at + needle.length)) {
      searchFrom = at + 1;
      continue;
    }
    const match = originalRange(text, map, at, at + needle.length);
    if (match.from < lastTo) {
      // Only where NFD put a mark before one that came earlier: this match began inside the last.
      searchFrom = at + 1;
      continue;
    }
    matches.push(match);
    lastTo = match.to;
    // On past the end of the match, and past the rest of a code point it ended inside.
    searchFrom = at + needle.length;
    while (searchFrom < folded.length && map[searchFrom]! < lastTo) {
      searchFrom++;
    }
  }
}
