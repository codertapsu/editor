import type { JSONContent } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, type Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import type { Mapping } from '@tiptap/pm/transform';
import type { Editor } from '@tiptap/react';

import type { AiTarget } from '../models/ai-target.model.js';
import type { EditorMarkdown } from '../models/editor-markdown.model.js';

import { type AiInput, chipKey, heldRange } from './ai-input.js';
import { closeUndoStep } from './undo-step.js';
import { undoState } from './y-keys.js';

/**
 * Where an answer of AI help goes: in place of the input (`replace`), after
 * the block the input ends in (`below`), or on from the input's end
 * (`continue`). Part of AI help's chunk, with its sheet (use-ai.tsx).
 */
export type AiPlace = 'replace' | 'below' | 'continue';

/**
 * An answer's node as the input allows it: a chip with the label the input
 * gave it, never the answer's; and none of the pictures the input did not
 * hold. Where taking a picture out would leave what held it empty (a table's
 * cell, a quote), an empty paragraph stays in its place.
 */
function allowedIn(node: JSONContent, input: AiInput): JSONContent {
  if (node.type === 'mention') {
    const label = input.chips.get(chipKey({ kind: String(node.attrs?.['kind']), id: String(node.attrs?.['id']) }));

    return label === undefined ? node : { ...node, attrs: { ...node.attrs, label } };
  }
  if (!node.content) {
    return node;
  }
  const content = node.content
    .filter((child) => child.type !== 'image' || input.images.has(String(child.attrs?.['src'])))
    .map((child) => allowedIn(child, input));

  return { ...node, content: content.length > 0 || node.content.length === 0 ? content : [{ type: 'paragraph' }] };
}

/**
 * An answer as a document, read as untrusted Markdown, as a paste is:
 * links and pictures through editor-core's checks, HTML as text, and at the
 * schema the editor may write now (`allowed`), lowered where it holds less.
 * A chip (`[Name](kind:id)`) is one only where the input named it, and then
 * with the label it had there: a model may rename a chip, or make up one,
 * and a host may notify the people a document mentions. Any other is its
 * label, as text, as a link that is refused keeps its text. A picture
 * (`![alt](address)`, or `![alt][name]` with `[name]: address`) is one only
 * where the input held it, at that address; any other goes, before it is
 * drawn in the preview or put in, as drawing it would fetch its address
 * (AiInput.images). A link stays: it takes a tap.
 */
export function readAnswer(answer: string, markdown: EditorMarkdown, input: AiInput, allowed: number): JSONContent {
  const json = markdown.markdownToDoc(answer, { chips: (chip) => input.chips.has(chipKey(chip)), ceiling: allowed });

  return allowedIn(json, input);
}

/** Lists, tables and image sliders: an answer goes after the whole of one, never into it as an item, a cell or a slide. */
const AROUND = new Set(['bulletList', 'orderedList', 'taskList', 'table', 'carousel']);

/**
 * Where blocks go after the block holding `end`: after its textblock, where
 * what holds that takes them (a callout, a tab's panel), else further out;
 * after a whole list, table or image slider it is in. Between blocks, there.
 */
export function belowPoint(doc: ProseMirrorNode, end: number, content: Fragment): number {
  const $end = doc.resolve(end);
  let depth = $end.depth;
  for (let level = 1; level <= $end.depth; level += 1) {
    if (AROUND.has($end.node(level).type.name)) {
      depth = level;
      break;
    }
  }
  for (let level = depth; level > 0; level -= 1) {
    const after = $end.index(level - 1) + 1;
    if ($end.node(level - 1).canReplace(after, after, content)) {
      return $end.after(level);
    }
  }

  return end;
}

/**
 * Where the input's end is now: through every change since AI help opened.
 * On a live note a collaborator's change to the block it is in rewrites
 * that whole block, which takes the position with it: then after what took
 * the block's place.
 */
function endNow(moves: Mapping, end: number): number {
  const mapped = moves.mapResult(end, -1);

  return mapped.deleted ? moves.map(end, 1) : mapped.pos;
}

/**
 * Puts an answer in (`content`, read with readAnswer), where `place` says,
 * for the input AI help sent from `target`, in one transaction. That
 * transaction is an undo step of its own, apart from the typing just before
 * it and just after it, so one Undo takes it back whole; on a live note it
 * reaches the others as one change of this person's, which Yjs's undo takes
 * back as well. The caret goes to its end.
 *
 * - `replace`: in place of the input, open at both ends as a paste is, so
 *   a sentence stays in its paragraph; the whole document's blocks, closed.
 *   Only while the range still holds the text that was sent (heldRange).
 * - `below`: as blocks, after the block holding the input's end (belowPoint):
 *   for the whole document, after its last block with anything in it, so
 *   the empty lines after that stay under the answer.
 * - `continue`: at the input's end. Where that is in a paragraph and the
 *   answer starts with one, that paragraph's text joins it (with a space
 *   between two words), and the rest follow as blocks after it. Several
 *   cells end in no paragraph (AiInput.end): their answer goes after the
 *   table whole, as `below` puts it.
 *
 * Returns whether it went in: false when Replace's range changed, or the
 * editor's filters took the transaction out.
 */
export function applyAnswer(
  editor: Editor,
  place: AiPlace,
  content: Fragment,
  input: AiInput,
  target: AiTarget,
): boolean {
  const { state } = editor;
  const { moves } = target.changes;
  const tr = state.tr;
  let caret: number;
  if (place === 'replace') {
    const range = heldRange(state.doc, moves, input);
    if (!range) {
      return false;
    }
    if (target.whole) {
      tr.replaceWith(range.from, range.to, content);
    } else {
      tr.replaceRange(range.from, range.to, Slice.maxOpen(content, false));
    }
    caret = tr.mapping.map(range.to, 1);
  } else {
    caret = endNow(moves, input.end);
    let blocks = content;
    const $end = tr.doc.resolve(caret);
    const first = content.firstChild;
    if (place === 'continue' && first?.type.name === 'paragraph' && $end.parent.type.name === 'paragraph') {
      // Two words run together without a space: one goes between them.
      const before = $end.parent.textBetween(0, $end.parentOffset, undefined, '\uFFFC');
      const space = /\S$/u.test(before) && /^[\p{L}\p{N}]/u.test(first.textContent);
      const words = space ? Fragment.from(editor.schema.text(' ')).append(first.content) : first.content;
      tr.insert(caret, words);
      caret += words.size;
      blocks = content.cut(first.nodeSize);
    }
    if (blocks.size > 0) {
      const at = belowPoint(tr.doc, caret, blocks);
      tr.insert(at, blocks);
      caret = at + blocks.size;
    }
  }
  if (!tr.docChanged) {
    return false;
  }
  tr.setSelection(Selection.near(tr.doc.resolve(caret), -1));
  const before = state.doc;
  // The step under way ends before this one: Yjs's on a live note, and
  // ProseMirror's history, for which the transaction says so itself.
  undoState(state)?.undoManager.stopCapturing();
  editor.view.dispatch(closeHistory(tr.scrollIntoView()));
  closeUndoStep(editor);

  return editor.state.doc !== before;
}
