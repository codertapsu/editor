import type { DocMention } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode, type Slice } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import type { Mapping } from '@tiptap/pm/transform';

import type { AiTarget } from '../models/ai-target.model.js';
import type { EditorMarkdown } from '../models/editor-markdown.model.js';

/**
 * What AI help sends (AiRequest.input), and what it keeps of it to check the
 * answer against: part of AI help's chunk, with its sheet (use-ai.tsx).
 */
export interface AiInput {
  /**
   * The range sent, in the document as it was when AI help opened
   * (AiTarget.doc): the selection's, without the spaces and the blocks it
   * holds nothing of at its edges (trimmed), or the whole document's. For
   * several cells (`cells`), the last one pressed's.
   */
  from: number;
  to: number;
  /**
   * Where the input ends, which `continue` writes on from and `below` goes
   * after: the selection's end, or the end of the document's last block with
   * anything in it, as its Markdown ends there too. For several cells, the
   * last one pressed's edge, after its blocks and in none of them, so that
   * both put the whole answer after the table (belowPoint) and join none of
   * it to that cell.
   */
  end: number;
  /** The input, as Markdown, chips as links (`[Mai Võ](user:mai)`): what is sent. */
  markdown: string;
  /** Its text (textOf): with nothing but white space in it, nothing is sent. */
  text: string;
  /**
   * Whether it is two or more of a table's cells, sent as a table of their
   * own (selectedCells): no answer can take their place, so it only goes
   * below the table.
   */
  cells: boolean;
  /** What the range held: Replace finds it there still, unchanged, or is not offered (heldRange). */
  range: Slice;
  /**
   * Whether the input's Markdown reads back as what the range holds
   * (carried): only then may an answer, which is Markdown, take its place
   * (Replace) without losing what Markdown cannot carry. Else it can only go
   * below.
   */
  replaceable: boolean;
  /**
   * The chips the input names, each by `kind:id`, with its label there: only
   * these are chips in an answer, and with these labels.
   */
  chips: ReadonlyMap<string, string>;
  /**
   * The addresses of the pictures in the input, as its Markdown reads back:
   * only these are pictures in an answer. Drawing a picture fetches its
   * address, and an address can carry the note's words to anyone's server,
   * or make a request to the app's own with the person's cookies: an answer
   * may name any, when words someone else put in the note ask the model to.
   */
  images: ReadonlySet<string>;
}

/** A chip's key: its kind and its id, as `[label](kind:id)` writes them. */
export const chipKey = (chip: Pick<DocMention, 'kind' | 'id'>): string => `${chip.kind}:${chip.id}`;

/** Adds the address of each picture in a document, as JSON, to `found`. */
function imagesIn(node: JSONContent, found: Set<string>): void {
  const src = node.attrs?.['src'];
  if (node.type === 'image' && typeof src === 'string') {
    found.add(src);
  }
  node.content?.forEach((child) => imagesIn(child, found));
}

/**
 * A range's text, each block on a line of its own, a line break as one too,
 * and any other leaf (a picture, a chip, a divider) as U+FFFC: something,
 * but no word. It says whether there is anything to send, and whether the
 * range still holds what was sent.
 */
export function textOf(doc: ProseMirrorNode, from: number, to: number): string {
  return doc.textBetween(from, to, '\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : '\uFFFC'));
}

/** Whether a text has nothing to send: no character but white space. */
export const isBlank = (text: string): boolean => !/\S/.test(text);

/** Whether an inline node at a range's edge starts (`side` 1) or ends (-1) with white space: a space of any kind, or a line break. */
function blank(node: ProseMirrorNode | null | undefined, side: -1 | 1): boolean {
  if (node?.type.name === 'hardBreak') {
    return true;
  }
  const text = node?.isText ? (node.text ?? '') : '';

  return text !== '' && /\s/u.test(side < 0 ? text.charAt(text.length - 1) : text.charAt(0));
}

/**
 * A selection's range without what it holds nothing of at its edges: the
 * spaces and line breaks at its start and its end, which stay outside it
 * (a double click selects a word with the space after it on some systems,
 * and an answer comes without), and the blocks it only touches (a drag that
 * ends at the start of the next paragraph has selected none of it, nor has
 * one that starts at the end of a paragraph selected any of that one). Left
 * in, Replace would take the spaces away, and join the answer to those
 * blocks.
 */
function trimmed(doc: ProseMirrorNode, from: number, to: number): [number, number] {
  let start = from;
  let end = to;
  while (start < end) {
    const $end = doc.resolve(end);
    if (!$end.parent.inlineContent) {
      break;
    }
    if ($end.parentOffset === 0) {
      const before = Selection.findFrom(doc.resolve($end.before()), -1, true);
      end = before && before.from >= start ? before.from : $end.before();
    } else if (blank($end.nodeBefore, -1)) {
      end -= 1;
    } else {
      break;
    }
  }
  while (start < end) {
    const $start = doc.resolve(start);
    if (!$start.parent.inlineContent) {
      break;
    }
    if ($start.parentOffset === $start.parent.content.size) {
      const after = Selection.findFrom(doc.resolve($start.after()), 1, true);
      start = after && after.from <= end ? after.from : $start.after();
    } else if (blank($start.nodeAfter, 1)) {
      start += 1;
    } else {
      break;
    }
  }

  return start < end ? [start, end] : [start, start];
}

/**
 * The cells a selection of two or more of a table's cells holds, as a
 * document of their own: a table of them alone, row by row, as copying them
 * would give (CellSelection.content). The selection's own `from` and `to`
 * are only the last cell pressed's. Null for any other selection, and for
 * one cell, which is sent as a range of text is.
 */
function selectedCells(doc: ProseMirrorNode, selection: Selection): ProseMirrorNode | null {
  if (!(selection instanceof CellSelection) || selection.ranges.length < 2) {
    return null;
  }
  const table = selection.$anchorCell.node(-1);
  const { content } = selection.content();
  // A whole table comes as itself; any other part of one as its rows.
  const rows = content.firstChild?.type === table.type ? content.firstChild.content : content;

  return doc.copy(Fragment.from(table.copy(rows)));
}

/**
 * Where a whole document's text ends: inside its last block with anything
 * in it, at the end of its text, or after that block when it holds no text
 * of its own (a list, a table); the empty paragraphs after it are not part
 * of the Markdown. With nothing in it, its start.
 */
function contentEnd(doc: ProseMirrorNode): number {
  let end = doc.content.size;
  for (let index = doc.childCount - 1; index >= 0; index -= 1) {
    const block = doc.child(index);
    if (!(block.type.name === 'paragraph' && block.content.size === 0)) {
      return block.isTextblock ? end - 1 : end;
    }
    end -= block.nodeSize;
  }

  return 0;
}

/** An empty paragraph: Markdown writes none at a document's start or its end, so none comes back there. */
const emptyLine = (node: ProseMirrorNode): boolean => node.type.name === 'paragraph' && node.content.size === 0;

/** A document without the empty paragraphs at its start and its end. */
function withoutEmptyEdges(doc: ProseMirrorNode): ProseMirrorNode {
  let first = 0;
  let last = doc.childCount;
  while (first < last && emptyLine(doc.child(first))) {
    first += 1;
  }
  while (last > first && emptyLine(doc.child(last - 1))) {
    last -= 1;
  }
  const blocks: ProseMirrorNode[] = [];
  for (let index = first; index < last; index += 1) {
    blocks.push(doc.child(index));
  }

  return doc.copy(Fragment.from(blocks));
}

/**
 * Whether `back` holds what `range` does, node for node: each one's type,
 * attributes and marks, and its text. Those on the range's open edges, the
 * `left` levels down its first children and the `right` levels down its
 * last ones (the range itself the first of them), count by what they hold
 * alone: Replace puts the answer inside them, and they keep their own type
 * and attributes (a paragraph's alignment, a table's widths).
 */
function carried(range: ProseMirrorNode, back: ProseMirrorNode, left: number, right: number): boolean {
  if (range.isText || back.isText) {
    return range.isText && back.isText && range.text === back.text && range.sameMarkup(back);
  }
  if ((left <= 0 && right <= 0 && !range.sameMarkup(back)) || range.childCount !== back.childCount) {
    return false;
  }
  const last = range.childCount - 1;
  for (let index = 0; index <= last; index += 1) {
    if (!carried(range.child(index), back.child(index), index === 0 ? left - 1 : 0, index === last ? right - 1 : 0)) {
      return false;
    }
  }

  return true;
}

/**
 * The input for AI help's target: the selection's range, trimmed, cut out of
 * the document with the blocks around it (a list item stays an item); two
 * or more of a table's cells, as a table of their own (selectedCells); or
 * the whole document, as Markdown. Its chips and its pictures are read back
 * from that Markdown as editor-core reads an answer's (at `ceiling`, the
 * schema the editor may write), each chip with the label it has there:
 * exactly the chips and the pictures that were sent. What reads back is
 * what an answer that changed nothing would put in: where it is not what
 * the range holds (a video becomes a link, underline and colours go, a
 * table of contents goes), Replace would lose it (AiInput.replaceable).
 * Markdown that could not be written is an input with nothing in it, which
 * is never sent.
 */
export function aiInput(
  { doc, from, to, whole, selection }: AiTarget,
  markdown: EditorMarkdown,
  ceiling: number,
): AiInput {
  const cells = whole ? null : selectedCells(doc, selection);
  const [start, end] = whole ? [0, doc.content.size] : cells ? [from, to] : trimmed(doc, from, to);
  const chips = new Map<string, string>();
  const images = new Set<string>();
  const range = cells ?? (whole ? doc : doc.cut(start, end));
  let written: string;
  let replaceable = false;
  try {
    written = markdown.docToMarkdown(range);
    // Read back as an answer would be, at the same ceiling, but with its own chips as chips.
    const back = markdown.markdownToDoc(written, {
      chips: (chip) => {
        if (!chips.has(chipKey(chip))) {
          chips.set(chipKey(chip), chip.label);
        }

        return true;
      },
      ceiling,
    });
    imagesIn(back, images);
    const read = doc.type.schema.nodeFromJSON(back);
    // The whole text is replaced whole, the empty lines around it aside; a selection, inside the
    // blocks it starts and ends in; several cells, never.
    replaceable =
      !cells &&
      (whole
        ? carried(withoutEmptyEdges(range), withoutEmptyEdges(read), 0, 0)
        : carried(range, read, doc.resolve(start).depth + 1, doc.resolve(end).depth + 1));
  } catch {
    written = '';
  }

  return {
    from: start,
    to: end,
    end: whole ? contentEnd(doc) : end,
    markdown: written,
    text: cells ? textOf(cells, 0, cells.content.size) : textOf(doc, start, end),
    cells: cells !== null,
    range: doc.slice(start, end),
    replaceable,
    chips,
    images,
  };
}

/**
 * The input's range in the document now, through every change made since
 * AI help opened (`moves`), if it still holds what was sent, its text and
 * its formatting alike: what Replace replaces. Null once anything in it
 * changed, or it is gone (on a live note, a collaborator's change to the
 * block it is in rewrites that whole block, and Replace is then not offered
 * either).
 */
export function heldRange(doc: ProseMirrorNode, moves: Mapping, input: AiInput): { from: number; to: number } | null {
  const from = moves.map(input.from, 1);
  const to = moves.map(input.to, -1);

  return from <= to && to <= doc.content.size && doc.slice(from, to).eq(input.range) ? { from, to } : null;
}
