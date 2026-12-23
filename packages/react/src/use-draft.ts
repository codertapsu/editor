import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import { draftDays, pruneDrafts, readDraft, removeDraft, writeDraft } from './editor/drafts.js';
import { SCHEMA_LOAD } from './editor/schema-ceiling.js';
import type { DraftOffer } from './models/draft-offer.model.js';
import type { EditorDraft } from './models/editor-draft.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorStorage } from './models/editor-storage.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';
import { atSchema, isBlankDoc, readEditorValue } from './rich-editor-value.js';

/** A change is saved once typing pauses this long, and at once when the page hides. */
export const DRAFT_SAVE_DELAY_MS = 800;
/**
 * And this long after it was made at the latest, when typing never pauses:
 * a WebView may close the page with no event to save it on.
 */
export const DRAFT_SAVE_WITHIN_MS = 1500;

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

interface DraftState {
  /** The same object for the editor's life. */
  controls: DraftControls;
  /** A draft offered beside other words, until it is answered: drawn above the text. */
  offer: DraftOffer | null;
}

/**
 * Keeps this editor's draft (RichEditorProps.draft), through the host's
 * storage. Each change is saved once typing pauses, or DRAFT_SAVE_WITHIN_MS
 * after it was made if it does not, and a pending one at once when the page
 * hides, goes, or takes the editor out (the host's setContent reports no
 * change, so what it loads is never a draft): whatever closes it, what was
 * typed is kept until the host calls clearDraft(). The draft is offered back
 * the first time the editor takes edits, so a value the host loads first
 * (holding `ready` back meanwhile) is in by then:
 * - an editor that holds nothing takes it back at once, with a notice to
 *   discard it. What that notice says is about the document as it was: it
 *   ends with the next change, as a delete's Undo does (Discard would take
 *   the new words too), or when the draft is let go of;
 * - one that holds other words keeps them, and offers the draft (`offer`)
 *   until it is answered, Restore or Discard. No time, edit or clearDraft()
 *   ends it: until it is answered, the draft offered stays at hand, and
 *   Restore is an edit Undo takes back, so answering late loses nothing
 *   typed meanwhile. Discard says so with Undo, which brings the draft and
 *   its offer back, until the next change;
 * - one that holds the same says nothing.
 */
export function useDraft(editor: Editor | null, options: DraftOptions): DraftState {
  const latest = useRef(options);
  latest.current = options;
  const [kept] = useState(() =>
    options.draft && options.storage
      ? { storage: options.storage, key: options.draft.key, ttlDays: draftDays(options.draft.ttlDays) }
      : null,
  );
  // The document to save once typing pauses, the timer that will, and when
  // the first change it holds unsaved was made.
  const pending = useRef<{ doc: ProseMirrorNode; timer: ReturnType<typeof setTimeout>; since: number } | null>(null);
  // Whether the draft was offered back yet, or let go of (clearDraft).
  const settled = useRef(false);
  // What the draft said last, while it shows: about the document as it was
  // then, it ends with the next change.
  const said = useRef<EditorNotice | null>(null);
  const [offer, setOffer] = useState<DraftOffer | null>(null);
  // The draft offered, while it is: whether the person typed since (what
  // they typed is then the one kept), and whether the document says it too.
  const offered = useRef<{ doc: JSONContent; typed: boolean; written: () => boolean } | null>(null);
  // The key the draft was read with, to tell a host that changes it later.
  const [firstKey] = useState(() => options.draft?.key ?? null);
  const warned = useRef(false);

  const [controls] = useState<
    DraftControls & {
      flush: () => void;
      cancel: () => void;
      say: (notice: EditorNotice) => void;
      withdraw: () => void;
      endOffer: () => void;
    }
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
    const endOffer = () => {
      offered.current = null;
      setOffer(null);
    };

    return {
      flush,
      cancel,
      say,
      withdraw,
      endOffer,
      clear: () => {
        cancel();
        settled.current = true;
        withdraw();
        const waiting = offered.current;
        if (!kept) {
          return;
        }
        if (waiting && !waiting.written()) {
          // What was sent is not the draft offered, and nobody answered
          // that yet: it is the one kept again, and goes on being offered.
          if (waiting.typed) {
            waiting.typed = false;
            writeDraft(kept.storage, kept.key, waiting.doc, { now: Date.now(), ttlDays: kept.ttlDays });
          }

          return;
        }
        endOffer();
        removeDraft(kept.storage, kept.key);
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
      if (offered.current) {
        offered.current.typed = true;
      }
      const now = performance.now();
      const since = pending.current?.since ?? now;
      if (pending.current) {
        clearTimeout(pending.current.timer);
      }
      // A pause is waited for anew after each change, but never past the
      // first one's time: typing without a pause would keep nothing.
      const wait = Math.min(DRAFT_SAVE_DELAY_MS, Math.max(0, since + DRAFT_SAVE_WITHIN_MS - now));
      pending.current = { doc: editor.state.doc, timer: setTimeout(controls.flush, wait), since };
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
      // Other words are there: they stay unless the draft is asked for, and
      // then Undo brings them back. What is typed meanwhile is saved as ever:
      // it is the draft from then on, the one offered still at hand here.
      const { endOffer, withdraw } = controls;
      const restore = ({ refocus }: { refocus: boolean }) => {
        if (editor.isEditable) {
          endOffer();
          load(draft, true, refocus);
          say({ text: t('rich-editor.draft-restored', 'Draft restored.'), undo: false });
        }
      };
      const discard = () => {
        // Nothing typed since: the draft kept is still the one offered.
        const dropped = offered.current !== null && !offered.current.typed;
        if (dropped) {
          removeDraft(kept.storage, kept.key);
        }
        endOffer();
        // Discard sits beside Restore, and a slip must not cost the draft:
        // Undo writes back what was dropped and offers it again. Like every
        // notice the draft says, this one ends with the next change, another
        // notice, or the draft let go of (clearDraft): after a change the
        // words typed are the draft, which writing this one back would
        // overwrite.
        const discarded: EditorNotice = {
          text: t('rich-editor.draft-discarded', 'Draft discarded.'),
          undo: false,
          action: {
            label: t('rich-editor.undo', 'Undo'),
            run: () => {
              if (!editor.isEditable || said.current !== discarded) {
                return;
              }
              withdraw();
              if (dropped) {
                writeDraft(kept.storage, kept.key, stored.doc, { now: Date.now(), ttlDays: kept.ttlDays });
              }
              // Offered again as it was: with words typed since, those stay
              // the draft kept, and a Discard after this one leaves them.
              offerDraft(!dropped);
            },
          },
        };
        say(discarded);
      };
      const offerDraft = (typed: boolean) => {
        offered.current = { doc: stored.doc, typed, written: () => draft.eq(editor.state.doc) };
        setOffer({ restore, discard });
      };
      offerDraft(false);
    }
  }, [editor, kept, options.editable, controls]);

  // The key is read once: another one later would save one item's words
  // under another's key, so the host hears of it, once, where its
  // developers look.
  const key = options.draft?.key ?? null;
  useEffect(() => {
    if (key !== firstKey && !warned.current) {
      warned.current = true;
      console.warn(
        'RichEditor: `draft` changed after the editor was built, and drafts keep the first one. ' +
          'To write another item, mount a new editor (in React, give it a new `key`).',
      );
    }
  }, [key, firstKey]);

  return { controls, offer };
}
