import type { DocMention } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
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
   * (AiTarget.doc): the selection's, trimmed (trimmed), or the whole
   * document's. For several cells (`cells`), the last one pressed's.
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
  /** Its text (textOf): Replace finds it there still, or is not offered. */
  text: string;
  /**
   * Whether it is two or more of a table's cells, sent as a table of their
   * own (selectedCells): no answer can take their place, so it only goes
   * below the table.
   */
  cells: boolean;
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

/**
 * A selection's range without the edges that hold nothing of a block: a
 * drag that ends at the start of the next paragraph has selected none of
 * it, nor has one that starts at the end of a paragraph selected any of
 * that one. Left in, Replace would join the answer to those blocks.
 */
function trimmed(doc: ProseMirrorNode, from: number, to: number): [number, number] {
  let start = from;
  let end = to;
  const $end = doc.resolve(end);
  if (start < end && $end.parent.inlineContent && $end.parentOffset === 0) {
    const before = Selection.findFrom(doc.resolve($end.before()), -1, true);
    end = before && before.from >= start ? before.from : $end.before();
  }
  const $start = doc.resolve(start);
  if (start < end && $start.parent.inlineContent && $start.parentOffset === $start.parent.content.size) {
    const after = Selection.findFrom(doc.resolve($start.after()), 1, true);
    start = after && after.from <= end ? after.from : $start.after();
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

/**
 * The input for AI help's target: the selection's range, trimmed, cut out of
 * the document with the blocks around it (a list item stays an item); two
 * or more of a table's cells, as a table of their own (selectedCells); or
 * the whole document, as Markdown. Its chips and its pictures are read back
 * from that Markdown as editor-core reads an answer's, each chip with the
 * label it has there: exactly the chips and the pictures that were sent.
 * Markdown that could not be written is an input with nothing in it, which
 * is never sent.
 */
export function aiInput({ doc, from, to, whole, selection }: AiTarget, markdown: EditorMarkdown): AiInput {
  const cells = whole ? null : selectedCells(doc, selection);
  const [start, end] = whole ? [0, doc.content.size] : cells ? [from, to] : trimmed(doc, from, to);
  const chips = new Map<string, string>();
  const images = new Set<string>();
  let written: string;
  try {
    written = markdown.docToMarkdown(cells ?? (whole ? doc : doc.cut(start, end)));
    const back = markdown.markdownToDoc(written, {
      chips: (chip) => {
        if (!chips.has(chipKey(chip))) {
          chips.set(chipKey(chip), chip.label);
        }

        return false;
      },
    });
    imagesIn(back, images);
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
    chips,
    images,
  };
}

/**
 * The input's range in the document now, through every change made since
 * AI help opened (`moves`), if it still holds the text that was sent: what
 * Replace replaces. Null once anything in it changed, or it is gone (on a
 * live note, a collaborator's change to the block it is in rewrites that
 * whole block, and Replace is then not offered either).
 */
export function heldRange(doc: ProseMirrorNode, moves: Mapping, input: AiInput): { from: number; to: number } | null {
  const from = moves.map(input.from, 1);
  const to = moves.map(input.to, -1);

  return from <= to && to <= doc.content.size && textOf(doc, from, to) === input.text ? { from, to } : null;
}
