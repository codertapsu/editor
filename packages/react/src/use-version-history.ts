import { closeHistory } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import { undoOffer } from './editor/deleted.js';
import { SCHEMA_LOAD } from './editor/schema-ceiling.js';
import { undoState } from './editor/y-keys.js';
import type { HistoryRestoreResult } from './mobile/history-sheet.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { HistoryProvider } from './models/history-provider.model.js';
import type { MoreItem } from './models/more-item.model.js';
import type { NoticeAction } from './models/notice-action.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';
import { atSchema, isRestorable, readEditorContent } from './rich-editor-value.js';

interface VersionHistoryOptions {
  /** The host's versions, where this surface offers them (PROFILE_TOOLS); else null, and nothing shows. */
  provider: HistoryProvider | null;
  /** A coarse pointer: after a restore the keyboard stays down, and the version shows whole. */
  touch: boolean;
  allowedSchema: () => number;
  /** The notice under the editor: a restore says so there, and offers Undo. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/** What the editor's root needs of version history: the More entry, the sheet's state, and what it does. */
interface VersionHistory {
  /** More options' entry; null where the surface offers no history. */
  item: MoreItem | null;
  /** Whether the sheet is open: the dock makes way meanwhile, as for every sheet. */
  open: boolean;
  provider: HistoryProvider | null;
  /** Closed with nothing restored: the editor takes focus back, inside the tap. */
  close: () => void;
  /** Puts a version's stored value in the editor, once the host has kept the document as it is. */
  restore: (value: unknown) => Promise<HistoryRestoreResult>;
}

/** Ends the undo step under way: what comes next is a step of its own (prosemirror-history's, and Yjs's). */
function closeUndoStep(editor: Editor) {
  undoState(editor.state)?.undoManager.stopCapturing();
  editor.view.dispatch(closeHistory(editor.state.tr));
}

/**
 * Version history (EditorHost.history), behind More options on the
 * surfaces that offer it (PROFILE_TOOLS): whether its sheet is open, and the
 * restore.
 *
 * A version saved for a newer schema than the editor may write is never
 * restored: the sheet offers no Restore for it, and the restore refuses it
 * too, before anything is kept and again right before it would go in.
 *
 * A restore keeps what it replaces first: it waits for the host's
 * checkpoint, and restores nothing if that fails, or if the sheet was closed
 * meanwhile. Then, only if the editor still takes edits (a note may have
 * gone read-only while the request was out), the version replaces the
 * document in one transaction, as stored content (SCHEMA_LOAD) at the schema
 * the editor may write. That transaction is an undo step of its own, apart
 * from the typing just before it and just after it, so Undo takes back the
 * restore and nothing else. With a shared document it reaches the others as
 * one change of this person's, which Yjs's undo takes back as well.
 *
 * The notice under the editor says so, and offers Undo, the dock's own
 * command, until this person's next change, after which Undo would take back
 * something else; a collaborator's change leaves it, as it leaves a delete's.
 */
export function useVersionHistory(editor: Editor | null, options: VersionHistoryOptions): VersionHistory {
  const latest = useRef(options);
  latest.current = options;
  const [open, setOpen] = useState(false);
  // Raised by every opening and closing: a restore still waiting for its
  // checkpoint when the sheet closes is called off.
  const attempt = useRef(0);
  // The restore's notice, while it may show: this person's next change ends it.
  const said = useRef<EditorNotice | null>(null);

  useEffect(() => {
    if (!editor) {
      return undefined;
    }
    const moved = ({ transaction }: { transaction: Transaction }) => {
      const shown = said.current;
      if (shown && undoOffer(transaction) !== null) {
        said.current = null;
        latest.current.notify((current) => (current === shown ? null : current));
      }
    };
    editor.on('transaction', moved);

    return () => {
      editor.off('transaction', moved);
    };
  }, [editor]);

  const { provider } = options;
  if (!editor || !provider) {
    return {
      item: null,
      open: false,
      provider: null,
      close: () => undefined,
      restore: () => Promise.resolve('failed'),
    };
  }

  // The dock's undo command: ProseMirror's history, or on a live note Yjs's,
  // which takes back this person's changes only.
  const undoRestore: NoticeAction['run'] = ({ refocus }) => {
    if (editor.isEditable && (refocus ? editor.chain().focus() : editor.chain()).undo().run()) {
      latest.current.notify({
        text: latest.current.translate.current('rich-editor.undone', 'Action undone.'),
        undo: false,
      });
    }
  };

  const restore = async (value: unknown): Promise<HistoryRestoreResult> => {
    if (!editor.isEditable) {
      return 'not-editable';
    }
    // The sheet's guard, again: a version saved for a newer schema than this
    // build's would go in without what this build does not know, and one
    // newer than the editor may write now, with what the others on the note
    // cannot read. Before the checkpoint, so nothing is kept for it.
    const stored = readEditorContent(value);
    if (!isRestorable(stored, latest.current.allowedSchema())) {
      return 'newer';
    }
    const mine = attempt.current;
    // What the restore replaces stays in the history: nothing is restored without it.
    if (provider.checkpoint) {
      try {
        await provider.checkpoint({ reason: 'pre-restore' });
      } catch {
        return 'not-kept';
      }
    }
    if (attempt.current !== mine) {
      return 'cancelled';
    }
    // Checked again, right before: an editor that stopped taking edits while
    // the request was out keeps its document, and so does one that may write
    // less meanwhile (someone on an older editor came to the note).
    if (editor.isDestroyed || !editor.isEditable) {
      return 'not-editable';
    }
    const allowed = latest.current.allowedSchema();
    if (!isRestorable(stored, allowed)) {
      return 'newer';
    }
    try {
      closeUndoStep(editor);
      editor.chain().setMeta(SCHEMA_LOAD, true).setContent(atSchema(stored.doc, allowed), { emitUpdate: true }).run();
      closeUndoStep(editor);
    } catch {
      return 'failed';
    }
    attempt.current += 1;
    setOpen(false);
    // With a mouse, the editor takes focus back at the top of what came in.
    // On a phone the keyboard stays down, so the version shows whole, with
    // the notice's Undo by the thumb.
    if (!latest.current.touch) {
      editor.commands.focus('start');
    }
    const notice: EditorNotice = {
      text: latest.current.translate.current('rich-editor.history-restored', 'Version restored.'),
      undo: false,
      action: { label: latest.current.translate.current('rich-editor.undo', 'Undo'), run: undoRestore },
    };
    said.current = notice;
    latest.current.notify(notice);

    return 'restored';
  };

  return {
    item: {
      id: 'history',
      label: options.translate.current('rich-editor.history-title', 'Version history'),
      icon: 'history',
      run: () => {
        attempt.current += 1;
        setOpen(true);
      },
    },
    open,
    provider,
    close: () => {
      attempt.current += 1;
      setOpen(false);
      editor.commands.focus();
    },
    restore,
  };
}
