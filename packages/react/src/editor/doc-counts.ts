import { chipAsText, type TextStats, textStats } from '@codertapsu/editor-core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/** How fast a reader reads, as editor-core's textStats has it. */
const WORDS_PER_MINUTE = 200;

/**
 * What a node holds, as editor-core's docStats counts it: the words and
 * characters of its lines (its text blocks, each one line), and how many
 * lines there are, as each break between two lines is one more character.
 */
interface Tally {
  locale: string;
  words: number;
  characters: number;
  lines: number;
}

/** Each node as it was counted last, in which language: a node never changes. */
const tallies = new WeakMap<ProseMirrorNode, Tally>();

/** Each document's counts, so that asking again gives the same object. */
const counted = new WeakMap<ProseMirrorNode, { locale: string; stats: TextStats }>();

/** An inline leaf as editor-core's docToText reads it: a chip as chipAsText says it; a hard break as a line break. */
function leafText(leaf: ProseMirrorNode): string {
  if (leaf.type.name === 'mention') {
    return chipAsText(leaf.attrs);
  }

  return leaf.type.name === 'hardBreak' ? '\n' : '';
}

function tally(node: ProseMirrorNode, locale: string): Tally {
  const known = tallies.get(node);
  if (known?.locale === locale) {
    return known;
  }
  const result: Tally = { locale, words: 0, characters: 0, lines: 0 };
  if (node.isTextblock) {
    // A line of docToText: its ends trimmed, and no line at all if nothing is left.
    const line = node.textBetween(0, node.content.size, undefined, leafText).trim();
    if (line !== '') {
      const stats = textStats(line, locale);
      result.words = stats.words;
      result.characters = stats.characters;
      result.lines = 1;
    }
  } else {
    node.forEach((child) => {
      const part = tally(child, locale);
      result.words += part.words;
      result.characters += part.characters;
      result.lines += part.lines;
    });
  }
  tallies.set(node, result);

  return result;
}

/**
 * The document's words, characters and reading time in `locale`, as
 * editor-core's docStats counts a stored one, without writing the live
 * document out and checking it again first: each text block is counted on
 * its own (textStats), once per language, and the counts are added up. A
 * change makes only the nodes it touched anew, and ProseMirror keeps the
 * rest, so typing in a long note counts that one block again and adds up
 * the others as they were.
 *
 * It comes to what docStats says, as no word or character runs across the
 * line break docStats puts between two blocks: that break is one character
 * more for each line after the first.
 */
export function docCounts(doc: ProseMirrorNode, locale: string): TextStats {
  const known = counted.get(doc);
  if (known?.locale === locale) {
    return known.stats;
  }
  const { words, characters, lines } = tally(doc, locale);
  const stats: TextStats = {
    words,
    characters: characters + Math.max(lines - 1, 0),
    readingMinutes: Math.ceil(words / WORDS_PER_MINUTE),
  };
  counted.set(doc, { locale, stats });

  return stats;
}
