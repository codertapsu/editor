import { dividerVariant, paletteToken } from '@codertapsu/editor-core';
import type { ChainedCommands } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Command, type EditorState, NodeSelection } from '@tiptap/pm/state';

import type { DividerState } from '../models/divider-state.model.js';

import { insertBlock } from './insert-block.js';
import { caretAfter } from './leave-block.js';

/**
 * A divider where the caret is, the caret then on a line of its own after
 * it: one undo step. As the "+" sheet's and "/"'s other blocks, it takes an
 * empty line's place, else goes after the line.
 */
export function insertDivider(chain: ChainedCommands): ChainedCommands {
  return insertBlock(chain, { type: 'horizontalRule' }, (tr, pos) => {
    caretAfter(tr, pos);
  });
}

/** The divider the selection holds (tapped or clicked), and where it starts. */
export function selectedDivider(state: EditorState): { node: ProseMirrorNode; pos: number } | null {
  const { selection } = state;

  return selection instanceof NodeSelection && selection.node.type.name === 'horizontalRule'
    ? { node: selection.node, pos: selection.from }
    : null;
}

/** The selected divider as the dock shows it, as editor-core draws it; null when the selection holds none. */
export function dividerState(state: EditorState): DividerState | null {
  const selected = selectedDivider(state);

  return selected
    ? { variant: dividerVariant(selected.node.attrs['variant']), color: paletteToken(selected.node.attrs['color']) }
    : null;
}

/**
 * Sets the selected divider's line or color (schema 2): one transaction,
 * the divider still selected. Canonical values only: a variant or a
 * palette token, null for solid or the default color.
 */
export function setDividerAttrs(attrs: Readonly<Record<string, unknown>>): Command {
  return (state, dispatch) => {
    const selected = selectedDivider(state);
    if (!selected) {
      return false;
    }
    if (dispatch) {
      const tr = state.tr.setNodeMarkup(selected.pos, undefined, { ...selected.node.attrs, ...attrs });
      dispatch(tr.setSelection(NodeSelection.create(tr.doc, selected.pos)));
    }

    return true;
  };
}
