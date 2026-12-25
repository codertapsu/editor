/** The most of a passage's own words that are kept with a comment, in characters. */
export const QUOTE_MOST = 500;
/** How many characters on either side of it tell it from the same words elsewhere. */
const AROUND = 32;
/** With this few of them left to go by, a passage whose own words have changed is not looked for. */
const LEAST_AROUND = 8;

/** A run of a line's text, and where in the document, or on the page, each of its characters is. */
export interface TextRun<Place> {
  text: string;
  /** Where the character at `offset` begins; at the run's length, where its last one ends. */
  place: (offset: number) => Place;
  /** Taken as one or not at all, whichever of its characters is meant: a chip. */
  whole?: boolean;
}

/**
 * The words of a document as one text: its lines with a space between two,
 * and every other run of spaces as one, so that the document in an editor and
 * the same one on a page read alike. What a passage is found in, and by it
 * where it is.
 */
export class PassageText<Place> {
  public readonly text: string;
  /** Of each character, its run and its place in it; none for the space between two lines. */
  private readonly from: ({ run: TextRun<Place>; offset: number } | null)[] = [];

  public constructor(lines: Iterable<Iterable<TextRun<Place>>>) {
    let text = '';
    for (const line of lines) {
      if (text !== '' && !text.endsWith(' ')) {
        text += ' ';
        this.from.push(null);
      }
      for (const run of line) {
        for (let offset = 0; offset < run.text.length; offset += 1) {
          const character = run.text[offset] as string;
          const space = /\s/.test(character);
          if (!space || (text !== '' && !text.endsWith(' '))) {
            text += space ? ' ' : character;
            this.from.push({ run, offset });
          }
        }
      }
    }
    this.text = text;
  }

  /** Where the characters from `start` to `end` are; null where they are none. */
  public range(start: number, end: number): { from: Place; to: Place } | null {
    let [first, last] = [start, end - 1];
    while (first <= last && !this.from[first]) {
      first += 1;
    }
    while (last >= first && !this.from[last]) {
      last -= 1;
    }
    const [head, tail] = [this.from[first], this.from[last]];

    return head && tail && first <= last
      ? {
          from: head.run.place(head.run.whole ? 0 : head.offset),
          to: tail.run.place(tail.run.whole ? tail.run.text.length : tail.offset + 1),
        }
      : null;
  }

  /** The characters whose places `holds`, first and past the last; null where it holds none. One of a chip has its place. */
  public within(holds: (place: Place) => boolean): { start: number; end: number } | null {
    let [start, end] = [-1, -1];
    this.from.forEach((each, index) => {
      if (each && holds(each.run.place(each.run.whole ? 0 : each.offset))) {
        start = start < 0 ? index : start;
        end = index + 1;
      }
    });

    return start < 0 ? null : { start, end };
  }
}

/** Where a comment belongs, as it is kept: a mark for a machine (`anchor`, printable ASCII), and the words for a reader. */
export interface KeptPassage {
  anchor: string;
  quote: string;
}

/** What an anchor holds. */
interface Marks {
  v: 1;
  /** The words before it and after it. */
  b: string;
  a: string;
  /** How far into the text it began, 0 to 1, and how long it was. */
  n: number;
  l: number;
  /** Its place in a shared document, as that keeps places (an editor's own). */
  y?: string;
}

/** Keeps a passage of `text`, with its place in a shared document (`live`) where there is one. */
export function keepPassage(text: string, start: number, end: number, live?: string | null): KeptPassage {
  const marks: Marks = {
    v: 1,
    b: text.slice(Math.max(0, start - AROUND), start),
    a: text.slice(end, end + AROUND),
    n: Math.round((start / Math.max(1, text.length)) * 1000) / 1000,
    l: end - start,
    ...(live && { y: live }),
  };

  return {
    // Any character a server might not keep, as JSON writes it.
    anchor: JSON.stringify(marks).replace(
      /[^\x20-\x7e]/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    ),
    // Not half of an emoji, which no database keeps, and no text has.
    quote: text
      .slice(start, Math.min(end, start + QUOTE_MOST))
      .replace(/[\uD800-\uDBFF]$/, '')
      .trim(),
  };
}

function marksIn(anchor: string): Marks | null {
  try {
    const { v, b, a, n, l, y } = JSON.parse(anchor) as Partial<Record<keyof Marks, unknown>>;

    return v === 1 && typeof b === 'string' && typeof a === 'string' && typeof n === 'number' && typeof l === 'number'
      ? { v, b, a, n, l, ...(typeof y === 'string' && { y }) }
      : null;
  } catch {
    return null;
  }
}

/** A passage's place in a shared document, as it was kept; null for one kept without. */
export const liveMarkOf = (anchor: string): string | null => marksIn(anchor)?.y ?? null;

/** How many characters two texts have alike, from their ends backwards, or from their beginnings. */
function alike(one: string, other: string, backwards: boolean): number {
  const most = Math.min(one.length, other.length);
  let count = 0;
  while (
    count < most &&
    (backwards ? one[one.length - 1 - count] === other[other.length - 1 - count] : one[count] === other[count])
  ) {
    count += 1;
  }

  return count;
}

function* occurrences(text: string, words: string): Generator<number> {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    yield at;
  }
}

/**
 * Where a kept passage is in `text` now: its words, and of the same words in
 * several places the one with the most of what was around it, else the
 * nearest to where it was. Where its own words have changed, what now stands
 * between the words that were around it. Null where neither is there any more.
 */
export function findPassage(text: string, { anchor, quote }: KeptPassage): { start: number; end: number } | null {
  const marks = marksIn(anchor);
  const words = quote.replace(/\s+/g, ' ').trim();
  if (words === '') {
    return null;
  }
  const { b = '', a = '', n = 0, l = words.length } = marks ?? {};
  const was = n * text.length;
  let best: { start: number; score: number } | null = null;
  for (const start of occurrences(text, words)) {
    const score = alike(text.slice(Math.max(0, start - AROUND), start), b, true);
    const after = alike(text.slice(start + words.length, start + words.length + AROUND), a, false);
    const whole = { start, score: score + after };
    if (
      !best ||
      whole.score > best.score ||
      (whole.score === best.score && Math.abs(start - was) < Math.abs(best.start - was))
    ) {
      best = whole;
    }
  }
  if (best) {
    const { start } = best;
    // A long one, of which only the beginning is quoted: to its end, where that still follows.
    const end = start + Math.max(words.length, Math.min(l, text.length - start));

    return {
      start,
      end: end === start + words.length || (a !== '' && text.startsWith(a, end)) ? end : start + words.length,
    };
  }

  return between(text, b.trim(), a.trim(), l, was);
}

/** What stands between two texts that were around a passage `length` long: the nearest to where it was. */
function between(
  text: string,
  before: string,
  after: string,
  length: number,
  was: number,
): { start: number; end: number } | null {
  if (before.length < LEAST_AROUND || after.length < LEAST_AROUND) {
    return null;
  }
  let best: { start: number; end: number } | null = null;
  for (const at of occurrences(text, before)) {
    const start = at + before.length + (text[at + before.length] === ' ' ? 1 : 0);
    const end = text.indexOf(after, start);
    // Not all that was written in there since, a page away.
    if (
      end > start &&
      end - start <= length * 3 + 100 &&
      (!best || Math.abs(start - was) < Math.abs(best.start - was))
    ) {
      best = { start, end: text[end - 1] === ' ' ? end - 1 : end };
    }
  }

  return best && best.end > best.start ? best : null;
}
