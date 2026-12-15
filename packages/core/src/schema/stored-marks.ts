import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type Selection, TextSelection, type Transaction } from '@tiptap/pm/state';

/**
 * The meta y-tiptap's sync plugin sets on each transaction that applies the
 * shared document, read by its key's name so this entry needs no Yjs.
 */
const Y_SYNC = 'y-sync$';

interface SyncMeta {
  isChangeOrigin?: boolean;
  isUndoRedoOperation?: boolean;
}

/** Whether `tr` applies a collaborator's change, or a plugin appended it to one. */
function fromCollaborator(tr: Transaction): boolean {
  const root = (tr.getMeta('appendedTransaction') as Transaction | undefined) ?? tr;
  const sync = root.getMeta(Y_SYNC) as SyncMeta | undefined;
  // This editor's own undo and redo come back through Yjs too.
  return sync?.isChangeOrigin === true && !sync.isUndoRedoOperation;
}

const caret = (selection: Selection) => (selection instanceof TextSelection ? selection.$cursor : null);

/**
 * Keeps the marks set for the next character typed (ProseMirror's stored
 * marks) across a collaborator's change. ProseMirror drops them whenever the
 * document or the selection changes, and y-tiptap changes both for every
 * remote edit. So a Bold pressed with nothing selected, a colour picked, or a
 * link turned off at the caret was lost before the next character, and the
 * words typed after a link joined it.
 *
 * y-tiptap rewrites each top-level block a change touches, then puts the
 * caret back at its place in the shared document. The marks are kept if the
 * caret is where its old position maps to or, when its block was rewritten,
 * inside the rewrite, less any the block there doesn't allow. This editor's
 * own changes, undo included, still clear them, as ProseMirror does, and so
 * does a remote change that leaves the caret elsewhere.
 */
export const KeepStoredMarks = Extension.create({
  name: 'keepStoredMarks',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('keepStoredMarks'),
        appendTransaction(transactions, oldState, newState) {
          const marks = oldState.storedMarks;
          const before = caret(oldState.selection);
          const after = caret(newState.selection);
          if (!marks || newState.storedMarks || !before || !after) {
            return null;
          }
          if (!transactions.every(fromCollaborator)) {
            return null;
          }

          const mapped = (assoc: number) => transactions.reduce((pos, tr) => tr.mapping.map(pos, assoc), before.pos);
          if (after.pos < mapped(-1) || after.pos > mapped(1)) {
            return null;
          }
          return newState.tr.setStoredMarks(after.parent.type.allowedMarks(marks));
        },
      }),
    ];
  },
});
