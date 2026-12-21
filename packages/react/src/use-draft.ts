import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import { draftDays, pruneDrafts, readDraft, removeDraft, writeDraft } from './editor/drafts.js';
import { SCHEMA_LOAD } from './editor/schema-ceiling.js';
import type { EditorDraft } from './models/editor-draft.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorStorage } from './models/editor-storage.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';
import { atSchema, isBlankDoc, readEditorValue } from './rich-editor-value.js';

/** A change is saved once typing pauses this long, and at once when the page hides. */
export const DRAFT_SAVE_DELAY_MS = 800;

interface DraftOptions {
  /** Read once, when the editor is built: null for no draft (a live note's editor has none). */
  draft: EditorDraft | null;
  storage: EditorStorage | null;
  /** Whether the editor takes edits now: a draft is offered back the first time it does. */
  editable: boolean;
  allowedSchema: () => number;
  /** The notice under the editor: the draft says there what became of it, and takes that back. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/** What the handle offers: dropping the draft once what it held is sent. */
interface DraftControls {
  clear: () => void;
}

/**
 * Keeps this editor's draft (RichEditorProps.draft), through the host's
 * storage. Each change is saved once typing pauses, and a pending one at
 * once when the page hides, goes, or takes the editor out (the host's
 * setContent reports no change, so what it loads is never a draft):
 * whatever closes it, what was typed is kept until the host calls
 * clearDraft(). The draft is offered back the first time the editor takes
 * edits, so a value the host loads first (holding `ready` back meanwhile)
 * is in by then: an editor that holds nothing takes it back at once, with
 * a notice to discard it; one that holds other words offers it, with a
 * notice to restore it; one that holds the same says nothing. What these
 * notices say is about the document as it was: they end with the next
 * change to it, as a delete's Undo does, or when the draft is let go of.
 */
export function useDraft(editor: Editor | null, options: DraftOptions): DraftControls {
  const latest = useRef(options);
  latest.current = options;
  const [kept] = useState(() =>
    options.draft && options.storage
      ? { storage: options.storage, key: options.draft.key, ttlDays: draftDays(options.draft.ttlDays) }
      : null,
  );
  // The document to save once typing pauses, and the timer that will.
  const pending = useRef<{ doc: ProseMirrorNode; timer: ReturnType<typeof setTimeout> } | null>(null);
  // Whether the draft was offered back yet, or let go of (clearDraft).
  const settled = useRef(false);
  // What the draft said last, while it shows: about the document as it was
  // then, it ends with the next change.
  const said = useRef<EditorNotice | null>(null);

  const [controls] = useState<
    DraftControls & { flush: () => void; cancel: () => void; say: (notice: EditorNotice) => void; withdraw: () => void }
  >(() => {
    const cancel = () => {
      if (pending.current) {
        clearTimeout(pending.current.timer);
        pending.current = null;
      }
    };
    const flush = () => {
      const doc = pending.current?.doc;
      cancel();
      if (!kept || !doc) {
        return;
      }
      const json = doc.toJSON() as JSONContent;
      if (isBlankDoc(json)) {
        removeDraft(kept.storage, kept.key);
      } else {
        writeDraft(kept.storage, kept.key, json, { now: Date.now(), ttlDays: kept.ttlDays });
      }
    };

    const say = (notice: EditorNotice) => {
      said.current = notice;
      latest.current.notify(notice);
    };
    // Only its own: a notice the editor said since stays.
    const withdraw = () => {
      const shown = said.current;
      said.current = null;
      if (shown) {
        latest.current.notify((current) => (current === shown ? null : current));
      }
    };

    return {
      flush,
      cancel,
      say,
      withdraw,
      clear: () => {
        cancel();
        settled.current = true;
        withdraw();
        if (kept) {
          removeDraft(kept.storage, kept.key);
        }
      },
    };
  });

  // Saving. The document is taken as each change leaves it (a node never
  // changes), so a save after the editor is gone still has it.
  useEffect(() => {
    if (!editor || !kept) {
      return undefined;
    }
    // Every change here is this person's: a live note, where others' come in, keeps no draft.
    const changed = () => {
      if (pending.current) {
        clearTimeout(pending.current.timer);
      }
      pending.current = { doc: editor.state.doc, timer: setTimeout(controls.flush, DRAFT_SAVE_DELAY_MS) };
    };
    // Any change ends what the draft said, the host's included. The draft's
    // own loads come before their notice, or are followed by the next one.
    const moved = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged) {
        controls.withdraw();
      }
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') {
        controls.flush();
      }
    };
    editor.on('update', changed);
    editor.on('transaction', moved);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', controls.flush);

    return () => {
      editor.off('update', changed);
      editor.off('transaction', moved);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', controls.flush);
      // Taken out with a change pending (a dialog closed unsent): it is kept.
      controls.flush();
    };
  }, [editor, kept, controls]);

  // Offering it back, once.
  useEffect(() => {
    if (!editor || !kept || !options.editable || settled.current) {
      return;
    }
    settled.current = true;
    const now = Date.now();
    pruneDrafts(kept.storage, now);
    const stored = readDraft(kept.storage, kept.key, now);
    if (!stored) {
      return;
    }
    let draft: ProseMirrorNode;
    try {
      draft = editor.schema.nodeFromJSON(atSchema(readEditorValue(stored.doc), latest.current.allowedSchema()));
    } catch {
      // Kept by a build whose schema this one cannot read: of no use here.
      removeDraft(kept.storage, kept.key);

      return;
    }
    if (draft.eq(editor.state.doc)) {
      return;
    }
    const t = latest.current.translate.current;
    const { say } = controls;
    // Stored content: the schema ceiling lets it in, and the host hears of it (onChange).
    const load = (doc: ProseMirrorNode, undoable: boolean, refocus: boolean) =>
      (refocus ? editor.chain().focus() : editor.chain())
        .setMeta(SCHEMA_LOAD, true)
        .setMeta('addToHistory', undoable)
        .setContent(doc.toJSON() as JSONContent, { emitUpdate: true })
        .run();

    if (isBlankDoc(editor.getJSON())) {
      // Nothing to lose: the draft goes in at once, as the start, not as an
      // edit to undo. Discarding it is one: Undo brings it back.
      const before = editor.state.doc;
      load(draft, false, false);
      say({
        text: t('rich-editor.draft-restored', 'Draft restored.'),
        undo: false,
        action: {
          label: t('rich-editor.draft-discard', 'Discard'),
          run: ({ refocus }) => {
            if (editor.isEditable) {
              load(before, true, refocus);
              controls.clear();
              say({ text: t('rich-editor.draft-discarded', 'Draft discarded.'), undo: false });
            }
          },
        },
      });
    } else {
      // Other words are there: they stay unless the draft is asked for, and then Undo brings them back.
      say({
        text: t('rich-editor.draft-found', 'You have an unsaved draft.'),
        undo: false,
        action: {
          label: t('rich-editor.draft-restore', 'Restore'),
          run: ({ refocus }) => {
            if (editor.isEditable) {
              load(draft, true, refocus);
              say({ text: t('rich-editor.draft-restored', 'Draft restored.'), undo: false });
            }
          },
        },
      });
    }
  }, [editor, kept, options.editable, controls]);

  return controls;
}
