import { closeHistory } from '@tiptap/pm/history';
import type { Editor } from '@tiptap/react';

import { undoState } from './y-keys.js';

/**
 * Ends the undo step under way, so that what comes next is a step of its
 * own: for ProseMirror's history, and on a live note for Yjs's undo manager,
 * which would otherwise take changes made close together as one. Called
 * around a change Undo should take back alone (a version restored, pasted
 * Markdown given its structure, a pasted link made its chip).
 */
export function closeUndoStep(editor: Editor) {
  undoState(editor.state)?.undoManager.stopCapturing();
  editor.view.dispatch(closeHistory(editor.state.tr));
}
