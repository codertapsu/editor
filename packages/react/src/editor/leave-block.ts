import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Command, type EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';

/**
 * Schema 2's blocks a caret leaves for the line after them: with
 * Mod-Enter from anywhere inside, or an Enter on their last empty line
 * (each block's own keys): steps, tabs and carousels.
 */
export const LEFT_BLOCKS: ReadonlySet<string> = new Set(['steps', 'tabs', 'carousel']);

/** In the code of a code group: tabs whose every panel is one code block (isCodeGroup). */
function inCodeGroup(state: EditorState): boolean {
  const { $from } = state.selection;
  if ($from.depth < 3 || $from.node(-1).type.name !== 'tab') {
    return false;
  }
  let code = true;
  $from.node(-2).forEach((tab) => {
    code &&= tab.childCount === 2 && tab.child(1).type.name === 'codeBlock';
  });

  return code;
}

/** The innermost block of `types` the selection is in, and where it starts. */
export function blockAround(
  state: EditorState,
  types: ReadonlySet<string>,
): { node: ProseMirrorNode; pos: number } | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (types.has($from.node(depth).type.name)) {
      return { node: $from.node(depth), pos: $from.before(depth) };
    }
  }

  return null;
}

/**
 * `tr` with the caret on a line of its own just after the block at `pos`:
 * in the empty paragraph already there, else in a new one. Null when no
 * paragraph can go there.
 */
export function caretAfter(tr: Transaction, pos: number): Transaction | null {
  const node = tr.doc.nodeAt(pos);
  const paragraph = tr.doc.type.schema.nodes['paragraph'];
  if (!node || !paragraph) {
    return null;
  }
  const after = pos + node.nodeSize;
  const $after = tr.doc.resolve(after);
  const next = $after.nodeAfter;
  if (next?.type === paragraph && next.content.size === 0) {
    return tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
  }
  if (!$after.parent.canReplaceWith($after.index(), $after.index(), paragraph)) {
    return null;
  }
  tr.insert(after, paragraph.create());

  return tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
}

/**
 * Leaves the innermost such block the caret is in, for a line just after
 * it: one undo step. Not from code, whose own Mod-Enter leaves the code,
 * unless it is a code group's: a line after the code would turn the group
 * into plain tabs, so the group is left instead.
 */
export const leaveBlock: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type.spec.code && !inCodeGroup(state)) {
    return false;
  }
  const block = blockAround(state, LEFT_BLOCKS);
  const tr = block ? caretAfter(state.tr, block.pos) : null;
  if (!tr) {
    return false;
  }
  dispatch?.(tr);

  return true;
};

/**
 * Mod-Enter leaves a block of steps (and soon tabs and carousels) for the
 * line after it. Its place in the editor's extensions puts it after the
 * suggestion lists, which keep their Enter, and before Tiptap's own.
 */
export const LeaveBlock = Extension.create({
  name: 'zreLeaveBlock',

  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => this.editor.commands.command(({ state, dispatch }) => leaveBlock(state, dispatch)),
    };
  },
});
