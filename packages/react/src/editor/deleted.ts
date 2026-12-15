import type { ChainedCommands } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { type Command, type EditorState, NodeSelection, type Transaction } from '@tiptap/pm/state';

import type { DeletedBlock } from '../models/deleted-block.model.js';

import { slideAt } from './carousel.js';
import { isSyncChange, syncMeta, undoState } from './y-keys.js';

/** The mark on a transaction that deleted a block from its controls: what it took. */
const DELETED = 'zreDeleted';

/**
 * `command`, its transaction marked with what it deletes (`what`, or worked
 * out from the state before it), so the editor can say so and offer Undo.
 */
export function deleting(what: DeletedBlock | ((state: EditorState) => DeletedBlock), command: Command): Command {
  return (state, dispatch, view) =>
    command(
      state,
      dispatch && ((tr) => dispatch(mark(state, tr, typeof what === 'string' ? what : what(state)))),
      view,
    );
}

/** A chain of Tiptap's own commands (a table's Delete row), marked as deleting `what`. */
export function deletingIn(chain: ChainedCommands, what: DeletedBlock): ChainedCommands {
  return chain.command(({ state, tr, dispatch }) => {
    if (dispatch) {
      mark(state, tr, what);
    }

    return true;
  });
}

/**
 * What a transaction means for the offer to undo a delete: a delete makes
 * one (what it took); this person's own edit, an undo or a redo ends it, as
 * Undo would now take back something else ('ended'); a collaborator's edit
 * or a selection leaves it (null), as Undo takes back one's own changes only.
 */
export function undoOffer(tr: Transaction): DeletedBlock | 'ended' | null {
  if (!tr.docChanged) {
    return null;
  }
  const what = tr.getMeta(DELETED) as DeletedBlock | undefined;
  if (what) {
    return what;
  }
  // A live note's undo and redo reach the editor as a change of the shared document.
  return !isSyncChange(tr) || syncMeta(tr)?.isUndoRedoOperation ? 'ended' : null;
}

/** What deleting the slide in view takes: the slider, with its last slide; else the slide's picture, or the slide. */
export function slideDeleted(state: EditorState): DeletedBlock {
  const at = slideAt(state);
  if (!at || at.carousel.node.childCount === 1) {
    return 'carousel';
  }

  return at.slide.node.type.name === 'image' ? 'picture' : 'slide';
}

/** What deleting the block selected whole takes, named by its type: a picture, a video, a divider… */
export function selectedDeleted(state: EditorState): DeletedBlock {
  const { selection } = state;
  const name = selection instanceof NodeSelection ? selection.node.type.name : null;
  switch (name) {
    case 'image':
    case 'video':
    case 'file':
    case 'embed':
      return name;
    case 'horizontalRule':
      return 'divider';
    default:
      return 'block';
  }
}

/**
 * The transaction marked, its undo step closed off before it, so Undo takes
 * back the delete alone and not the typing just before it: in a live note
 * Yjs's undo manager keeps the steps, else ProseMirror's history.
 */
function mark(state: EditorState, tr: Transaction, what: DeletedBlock): Transaction {
  undoState(state)?.undoManager.stopCapturing();

  return closeHistory(tr).setMeta(DELETED, what);
}
