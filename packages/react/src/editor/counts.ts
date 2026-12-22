import type { TextStats } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

import type { EditorCounts } from '../models/editor-counts.model.js';

import { docCounts } from './doc-counts.js';
import { SCHEMA_LOAD } from './schema-ceiling.js';
import { isLocalEdit } from './y-keys.js';

/**
 * While the document changes, its counts are read again at most this often,
 * with every change made meanwhile: a keystroke never waits for a long note
 * to be counted, and a burst of typing costs one count.
 */
export const COUNTS_DELAY_MS = 250;

/** A document as it was counted: in which language, and what it came to. */
interface Counted {
  doc: ProseMirrorNode;
  locale: string;
  stats: TextStats;
}

const sameStats = (a: TextStats, b: TextStats): boolean =>
  a.words === b.words && a.characters === b.characters && a.readingMinutes === b.readingMinutes;

/** An edit this person made here (isLocalEdit), and not a document loaded as stored (SCHEMA_LOAD). */
const byEditOf = (transaction: Transaction): boolean =>
  isLocalEdit(transaction) && transaction.getMeta(SCHEMA_LOAD) !== true;

/**
 * Counts `editor`'s document as editor-core's docStats counts a stored one
 * (docCounts), in the language `locale` gives when it counts: one line per
 * text block, so the words of two blocks never run together, and a mention
 * as its chip reads. It counts only after a change to the document, never
 * for a selection that moved or a step that changed nothing (the document
 * is the same object then), and only while something listens: the first
 * change starts a wait of COUNTS_DELAY_MS, and the count at its end takes
 * in every change made meanwhile. Changes come as transactions, typed,
 * loaded with setContent (which reports no update) or a collaborator's.
 *
 * What the listeners are shown stays the same object while the numbers do,
 * so a change that leaves them as they were draws nothing again, and it is
 * known whether a change it took in was this person's edit (byEdit). Once
 * the last listener goes, it forgets what it showed: whatever listens next
 * is shown the document as it is then, not as it was.
 */
export function createCounts(editor: Editor, locale: () => string): EditorCounts {
  const listeners = new Set<() => void>();
  // The document counted last, for whoever asks next while it stands.
  let counted: Counted | null = null;
  // What the listeners were shown last; null while nobody has been.
  let shown: Counted | null = null;
  // Whether a change since then was this person's edit, and whether one was among those shown.
  let edited = false;
  let shownByEdit = false;
  let timer = 0;

  const count = (): Counted => {
    const doc = editor.state.doc;
    const language = locale();
    if (!counted || counted.doc !== doc || counted.locale !== language) {
      const stats = docCounts(doc, language);
      counted = { doc, locale: language, stats: counted && sameStats(counted.stats, stats) ? counted.stats : stats };
    }

    return counted;
  };

  // The wait is over: the listeners are shown the document as it is now,
  // and told only if that changes a number.
  const publish = () => {
    timer = 0;
    if (editor.isDestroyed || listeners.size === 0) {
      return;
    }
    const before = shown?.stats;
    shown = count();
    shownByEdit = edited;
    edited = false;
    if (shown.stats !== before) {
      for (const listener of [...listeners]) {
        listener();
      }
    }
  };

  // A change to the document starts the wait, unless one already runs,
  // which will count this change too.
  const wait = () => {
    if (timer === 0 && editor.state.doc !== shown?.doc) {
      timer = window.setTimeout(publish, COUNTS_DELAY_MS);
    }
  };
  // Any transaction; whose change it was is read on the root one, as what a
  // plugin appends follows from it.
  const changed = ({ transaction }: { transaction: Transaction }) => {
    if (byEditOf(transaction)) {
      edited = true;
    }
    wait();
  };

  return {
    get: () => {
      // Asked for first, or the language changed since: counted at once.
      if (!shown || shown.locale !== locale()) {
        shown = count();
      }

      return shown.stats;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        editor.on('transaction', changed);
        // A change between what was shown and now, while nothing listened.
        if (shown) {
          wait();
        }
      }

      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) {
          return;
        }
        editor.off('transaction', changed);
        window.clearTimeout(timer);
        timer = 0;
        shown = null;
        edited = false;
        shownByEdit = false;
      };
    },
    byEdit: () => shownByEdit,
  };
}
