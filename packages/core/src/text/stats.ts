import type { RenderableDoc } from '../render/html.js';
import { docToText } from '../render/text.js';

/** How much there is to read in a text. */
export interface TextStats {
  /** Words as the language splits them: numbers count, punctuation and emoji do not. */
  words: number;
  /**
   * Characters as a reader counts them (grapheme clusters): a letter with its combining marks, or
   * an emoji with its modifiers, is one. Spaces and line breaks count too, as in most editors'
   * "characters with spaces".
   */
  characters: number;
  /** Minutes to read it at 200 words a minute, rounded up: 0 when there are no words. */
  readingMinutes: number;
}

const WORDS_PER_MINUTE = 200;

/**
 * Words when the runtime has no Intl.Segmenter: runs of letters and digits with their marks ("H2O",
 * a "Việt" typed with combining marks), joined across an apostrophe or a full stop ("don't",
 * "3.14", "example.com") and across a comma before a digit ("1,000"), as the segmenter joins them.
 * Scripts written without spaces (Chinese, Thai) come out as one word per run.
 */
const FALLBACK_WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}_]*(?:(?:['’.]|,(?=\p{N}))[\p{L}\p{N}][\p{L}\p{M}\p{N}_]*)*/gu;

/**
 * Characters when the runtime has no Intl.Segmenter: code points, each combining mark counted with
 * the character before it, so a Vietnamese letter typed with combining marks is still one. An emoji
 * made of several code points counts each of them.
 */
const FALLBACK_CHARACTER = /\P{M}\p{M}*|\p{M}+/gu;

const segmenters = new Map<string, Intl.Segmenter>();

/** A segmenter, made once per granularity and locale, or null where the runtime has none. */
function segmenter(granularity: 'word' | 'grapheme', locale: string | undefined): Intl.Segmenter | null {
  // Checked on every call, not once: an older engine has none, and a test can take it away.
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return null;
  }

  const key = `${granularity} ${locale ?? ''}`;
  let cached = segmenters.get(key);
  if (!cached) {
    try {
      cached = new Intl.Segmenter(locale || undefined, { granularity });
    } catch {
      // A malformed tag ("en_US") splits text as the runtime's own language does, rather than throw.
      cached = new Intl.Segmenter(undefined, { granularity });
    }
    segmenters.set(key, cached);
  }
  return cached;
}

function countWords(text: string, locale: string | undefined): number {
  const words = segmenter('word', locale);
  if (!words) {
    return text.match(FALLBACK_WORD)?.length ?? 0;
  }

  let count = 0;
  for (const segment of words.segment(text)) {
    if (segment.isWordLike) {
      count++;
    }
  }
  return count;
}

function countCharacters(text: string): number {
  // Grapheme clusters are the same in every language, so one segmenter serves them all.
  const graphemes = segmenter('grapheme', undefined);
  if (!graphemes) {
    return text.match(FALLBACK_CHARACTER)?.length ?? 0;
  }

  let count = 0;
  for (const _segment of graphemes.segment(text)) {
    count++;
  }
  return count;
}

/**
 * Words, characters and reading time of a text. Words come from Intl.Segmenter in `locale` (the
 * runtime's language when left out), counting only word-like segments, so "don't" and "3.14" are
 * one word each and "—" or "👍" none. A runtime without Intl.Segmenter falls back to a regular
 * expression that agrees with it on text written with spaces between words.
 */
export function textStats(text: string, locale?: string): TextStats {
  const words = countWords(text, locale);
  return {
    words,
    characters: countCharacters(text),
    readingMinutes: Math.ceil(words / WORDS_PER_MINUTE),
  };
}

/**
 * textStats for a stored document (an envelope, a document's JSON or a ProseMirror node), read
 * through docToText: one line per text block, so the last word of one block never runs into the
 * first of the next, whether the blocks are paragraphs, list items or table cells. A mention reads
 * as its chip does, `@Name`: its label's words count, and the @ is a character. Media adds nothing.
 * Each line break counts as a character, like any other whitespace.
 */
export function docStats(input: RenderableDoc, locale?: string): TextStats {
  return textStats(docToText(input), locale);
}
