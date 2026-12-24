import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  type Command,
  type EditorState,
  NodeSelection,
  Selection,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';

import type { Block } from '../models/block.model.js';

const ITEMS: ReadonlySet<string> = new Set(['listItem', 'taskItem']);

/** List items move inside their list; any other block moves as its top-level block. */
export const isListItem = (node: ProseMirrorNode): boolean => ITEMS.has(node.type.name);

/**
 * The block the dock's block actions act on: the list item the selection
 * is in, else its top-level block (a paragraph in a callout, a table or a
 * section is the whole callout, table or section). A selected top-level
 * picture is itself.
 */
export function blockAt(state: EditorState): Block | null {
  const { selection } = state;
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (isListItem($from.node(depth))) {
      return { node: $from.node(depth), pos: $from.before(depth) };
    }
  }
  if ($from.depth > 0) {
    return { node: $from.node(1), pos: $from.before(1) };
  }

  return selection instanceof NodeSelection ? { node: selection.node, pos: selection.from } : null;
}

/**
 * The selection again, its block moved from `from` to `to`: at the same
 * place in it. A selection reaching past the block keeps only its anchor.
 */
function movedSelection(state: EditorState, tr: Transaction, block: Block, to: number): Selection {
  const { selection } = state;
  const shift = to - block.pos;
  const end = block.pos + block.node.nodeSize;
  if (selection instanceof NodeSelection && selection.from >= block.pos && selection.to <= end) {
    return NodeSelection.create(tr.doc, selection.from + shift);
  }
  if (selection instanceof TextSelection) {
    const inside = (pos: number) => pos > block.pos && pos < end;
    const anchor = selection.anchor + shift;
    const head = inside(selection.head) ? selection.head + shift : anchor;

    return inside(selection.anchor)
      ? TextSelection.create(tr.doc, anchor, head)
      : Selection.near(tr.doc.resolve(to + 1));
  }

  return Selection.near(tr.doc.resolve(to + 1));
}

/**
 * Moves the block past its neighbour in the same parent, up (-1) or down
 * (1): one transaction, one undo step. False at the parent's first or last
 * block, so it doubles as the button's "can it move" check.
 *
 * The neighbour moves around the block, not the block around it: it is
 * inserted on the far side and deleted from the near one. The block's own
 * positions only shift, so the selection, ProseMirror's undo and redo, and
 * a collaborator's caret in it all keep their place. In a shared note it is
 * the neighbour that Yjs deletes and inserts again: someone typing in that
 * exact neighbour at that moment loses the edit in flight to the deleted
 * copy, as with any move in a CRDT.
 */
export function moveBlock(direction: -1 | 1): Command {
  return (state, dispatch) => {
    const block = blockAt(state);
    if (!block) {
      return false;
    }
    const $block = state.doc.resolve(block.pos);
    const index = $block.index() + direction;
    if (index < 0 || index >= $block.parent.childCount) {
      return false;
    }
    if (dispatch) {
      const neighbour = $block.parent.child(index);
      const start = block.pos;
      const end = block.pos + block.node.nodeSize;
      const tr = state.tr;
      if (direction === -1) {
        tr.insert(end, neighbour).delete(start - neighbour.nodeSize, start);
      } else {
        tr.delete(end, end + neighbour.nodeSize).insert(start, neighbour);
      }
      dispatch(tr.scrollIntoView());
    }

    return true;
  };
}

/** A copy of the block just after it, the selection in the copy at the same place: one undo step. */
export const duplicateBlock: Command = (state, dispatch) => {
  const block = blockAt(state);
  if (!block) {
    return false;
  }
  if (dispatch) {
    const to = block.pos + block.node.nodeSize;
    const tr = state.tr.insert(to, block.node);
    dispatch(tr.setSelection(movedSelection(state, tr, block, to)).scrollIntoView());
  }

  return true;
};

/**
 * Deletes the block: one undo step. The last item of a list takes the list
 * with it, and the only block of a note leaves an empty line, as deleteRange
 * keeps the document valid.
 */
export const deleteBlock: Command = (state, dispatch) => {
  const block = blockAt(state);
  if (!block) {
    return false;
  }
  if (dispatch) {
    dispatch(state.tr.deleteRange(block.pos, block.pos + block.node.nodeSize).scrollIntoView());
  }

  return true;
};

/**
 * Alt+Shift+↑/↓ moves the block, as the dock's Move up and Move down do.
 * Nothing else binds them: tables and lists take plain and Shift arrows.
 */
export const BlockMoves = Extension.create({
  name: 'zreBlockMoves',

  addKeyboardShortcuts() {
    return {
      'Alt-Shift-ArrowUp': () => this.editor.commands.command(({ state, dispatch }) => moveBlock(-1)(state, dispatch)),
      'Alt-Shift-ArrowDown': () => this.editor.commands.command(({ state, dispatch }) => moveBlock(1)(state, dispatch)),
    };
  },
});
