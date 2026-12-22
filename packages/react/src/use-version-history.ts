import type { Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import { undoOffer } from './editor/deleted.js';
import { SCHEMA_LOAD } from './editor/schema-ceiling.js';
import { closeUndoStep } from './editor/undo-step.js';
import { focusFree } from './focus-free.js';
import type { HistoryRestoreResult } from './mobile/history-sheet.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { HistoryProvider } from './models/history-provider.model.js';
import type { MoreItem } from './models/more-item.model.js';
import type { NoticeAction } from './models/notice-action.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';
import { atSchema, isRestorable, readEditorContent } from './rich-editor-value.js';

type SheetModule = typeof import('./mobile/history-sheet.js');

/**
 * The sheet's code, loaded the first time version history opens, since most
 * visits to a note never open it: a chunk of its own, off the editor's first
 * load, with the sheet's own Vietnamese, which is added to the editor's words
 * as it comes (addEditorWords). One request, which every editor on the page
 * shares; one that fails is forgotten, so the next press asks again.
 */
let sheetModule: Promise<SheetModule> | null = null;

function loadSheet(): Promise<SheetModule> {
  // Named for webpack, as the code highlighter's chunk is.
  sheetModule ??= import(/* webpackChunkName: "editor-history" */ './mobile/history-sheet.js').then(
    (sheet) => {
      addEditorWords(sheet.HISTORY_VI);

      return sheet;
    },
    (error: unknown) => {
      sheetModule = null;
      throw error;
    },
  );

  return sheetModule;
}

interface VersionHistoryOptions {
  /** The host's versions, where this surface offers them (PROFILE_TOOLS); else null, and nothing shows. */
  provider: HistoryProvider | null;
  /** A coarse pointer: after a restore the keyboard stays down, and the version shows whole. */
  touch: boolean;
  /** What had focus when More options opened (openerOf): the More button, reached with the keyboard, or the editor. */
  moreOpener: () => Opener | null;
  allowedSchema: () => number;
  /** The notice under the editor: a restore says so there, and offers Undo; a sheet that cannot load says so. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/** What the editor's root needs of version history: the More entry, the sheet's state, and what it does. */
interface VersionHistory {
  /** More options' entry; null where the surface offers no history. */
  item: MoreItem | null;
  /** Whether the sheet is open, or its code on the way: the dock makes way meanwhile, as for every sheet. */
  open: boolean;
  provider: HistoryProvider | null;
  /** The sheet, once its code is in (it loads the first time the sheet opens); null until then. */
  Sheet: SheetModule['HistorySheet'] | null;
  /** Closed with nothing restored: focus goes back to what had it when the sheet opened, inside the tap. */
  close: () => void;
  /** Puts a version's stored value in the editor, once the host has kept the document as it is. */
  restore: (value: unknown) => Promise<HistoryRestoreResult>;
  /** The handle's openHistory: opens the sheet from the host's own menu; false where none is offered. */
  openHistory: () => boolean;
}

/** What had focus when the sheet opened: it takes focus back once the sheet closes. */
export interface Opener {
  element: Element;
  /** Its name: a button of the editor's own toolbar is found again by it, once the dock is drawn anew. */
  label: string | null;
  /** Inside the editor's surface: the editor, or its toolbar. */
  own: boolean;
}

/**
 * `element` as the opener of a sheet: taken while it is still in the page,
 * since a button of the dock goes with the dock as the sheet opens. Null for
 * nothing (no element, or the page's body).
 */
export function openerOf(element: Element | null, editor: Editor): Opener | null {
  if (!element || element === element.ownerDocument.body) {
    return null;
  }

  return {
    element,
    label: element.getAttribute('aria-label'),
    own: Boolean(editor.view.dom.closest('.zre')?.contains(element)),
  };
}

/**
 * Version history (EditorHost.history), behind More options on the
 * surfaces that offer it (PROFILE_TOOLS), or opened from the host's own menu
 * (the handle's openHistory), also while the editor takes no edits: whether
 * its sheet is open, and the restore. Closed, it gives focus back to what had
 * it when it opened: the editor, the More button, or the host's own button.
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
  const [sheet, setSheet] = useState<SheetModule | null>(null);
  // Raised by every opening and closing: a restore still waiting for its
  // checkpoint when the sheet closes is called off.
  const attempt = useRef(0);
  // The restore's notice, while it may show: this person's next change ends it.
  const said = useRef<EditorNotice | null>(null);
  const opener = useRef<Opener | null>(null);
  // What takes focus back as the sheet closes, until the sheet has gone.
  const returning = useRef<Opener | null>(null);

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

  // Gone: a sheet still loading opens nowhere.
  useEffect(
    () => () => {
      attempt.current += 1;
    },
    [],
  );

  // Once the sheet has gone, what had focus as it opened has it, or takes it
  // now: an effect of the sheet's still due from its opening may have moved
  // focus into it after the close, and a button of the dock is drawn anew as
  // the dock comes back, found again by its name. With none (a dock that
  // shows only while the editor has focus), the editor takes focus.
  useEffect(() => {
    const back = returning.current;
    if (open || !back || !editor || editor.isDestroyed) {
      return;
    }
    returning.current = null;
    // The editor's focus command waits a frame: the sheet is gone by then.
    if (editor.view.dom.contains(back.element)) {
      return;
    }
    const target = back.element.isConnected
      ? back.element
      : Array.from(editor.view.dom.closest('.zre')?.querySelectorAll('[role="toolbar"] button') ?? []).find(
          (each) => back.own && back.label !== null && each.getAttribute('aria-label') === back.label,
        );
    if (target instanceof HTMLElement) {
      if (target.ownerDocument.activeElement !== target) {
        target.focus();
      }
    } else if (back.own) {
      editor.commands.focus();
    }
  }, [open, editor]);

  const { provider } = options;
  if (!editor || !provider) {
    return {
      item: null,
      open: false,
      provider: null,
      Sheet: null,
      close: () => undefined,
      restore: () => Promise.resolve('failed'),
      openHistory: () => false,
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
    opener.current = null;

    return 'restored';
  };

  // Focus goes back to what had it when the sheet opened: the editor, the
  // More button, or the host's own button, inside the tap, as a phone's
  // keyboard needs; the effect above sees it there once the sheet has gone.
  // Nothing had it: nothing takes it.
  const giveFocusBack = () => {
    const back = opener.current;
    opener.current = null;
    returning.current = back;
    if (!back) {
      return;
    }
    if (editor.view.dom.contains(back.element)) {
      editor.commands.focus();
    } else if (back.element.isConnected && back.element instanceof HTMLElement) {
      back.element.focus();
    }
  };

  // Open at once, the dock out of the way; the sheet shows once its code is
  // in. If it cannot load, the notice says so, and the next press asks again;
  // focus goes back to what had it as it opened only if nothing else took it
  // while the code was on its way (focusFree): someone who went on to the
  // page's title, or into the text, stays there, and what they type with it.
  const show = (from: Opener | null): boolean => {
    if (editor.isDestroyed) {
      return false;
    }
    if (open) {
      return true;
    }
    opener.current = from;
    attempt.current += 1;
    const mine = attempt.current;
    setOpen(true);
    loadSheet().then(setSheet, () => {
      if (attempt.current !== mine || editor.isDestroyed) {
        return;
      }
      attempt.current += 1;
      setOpen(false);
      latest.current.notify({
        text: latest.current.translate.current(
          'rich-editor.history-unavailable',
          "Couldn't load version history. Check your connection and try again.",
        ),
        undo: false,
      });
      if (opener.current && focusFree(opener.current.element)) {
        giveFocusBack();
      } else {
        opener.current = null;
      }
    });

    return true;
  };

  return {
    item: {
      id: 'history',
      label: options.translate.current('rich-editor.history-title', 'Version history'),
      icon: 'history',
      // Nothing had focus as More options opened: the editor takes it back, as when More closes.
      run: () => show(latest.current.moreOpener() ?? openerOf(editor.view.dom, editor)),
    },
    open,
    provider,
    Sheet: sheet?.HistorySheet ?? null,
    close: () => {
      attempt.current += 1;
      setOpen(false);
      giveFocusBack();
    },
    restore,
    openHistory: () => show(editor.isDestroyed ? null : openerOf(document.activeElement, editor)),
  };
}
