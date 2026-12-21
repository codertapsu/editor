import type { EditorHost, HistoryEntry, HistoryProvider, MentionSource } from '@codertapsu/editor-react';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import type { JSONContent } from '@tiptap/core';

import { sampleDocument } from './sample';
import { editorLanguage, onSettingsChange } from './settings';
import { storeUpload } from './uploads';

/** The largest file the playground keeps: Cache Storage holds more, but a demo needs no more. */
const MAX_UPLOAD = 10 * 1024 * 1024;

/**
 * What the playground lends its editors, as an app would: the reader's language, uploads (kept in this
 * browser, see uploads.ts), their size limit, where the recent emoji are kept, and Beautify's formatter.
 */
export const host: EditorHost = {
  i18n: { locale: editorLanguage, subscribe: onSettingsChange },
  upload: storeUpload,
  maxFileSize: () => MAX_UPLOAD,
  storage: window.localStorage,
  codeFormatter: prettierFormatter,
};

/** Whom "@" lists: made-up people. */
export const people: MentionSource = {
  initialData: [
    { id: 'an', name: 'An Nguyễn' },
    { id: 'binh', name: 'Bình Trần' },
    { id: 'chi', name: 'Chi Lê' },
    { id: 'dung', name: 'Dũng Phạm' },
    { id: 'emma', name: 'Emma Wilson' },
    { id: 'hana', name: 'Hana Sato' },
    { id: 'lucas', name: 'Lucas Martin' },
    { id: 'mai', name: 'Mai Võ' },
  ],
};

/** How long the playground's versions take to answer, as a server would. */
const VERSIONS_LATENCY = 300;

/** What `answer` gives, a moment later, as from a server; rejected with the abort's reason once `signal` aborts. */
function later<T>(answer: () => T, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      try {
        resolve(answer());
      } catch (error) {
        reject(error);
      }
    }, VERSIONS_LATENCY);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** The tour as it was being written: its first `blocks` blocks. */
function tourSoFar(blocks: number): JSONContent {
  const tour = sampleDocument();
  return { ...tour, content: tour.content?.slice(0, blocks) };
}

/** `days` days before today, at `hours`:`minutes` on the reader's clock. */
function daysAgo(days: number, hours: number, minutes: number): Date {
  const at = new Date();
  at.setDate(at.getDate() - days);
  at.setHours(hours, minutes, 0, 0);
  return at;
}

/**
 * A note's versions, kept as an app's server would keep them (EditorHost.history), in memory for the
 * editor page: three of the tour as it was being written, by made-up people, then one each time "Save
 * this version" or a restore asks for one, of the document the page shows then (`follow`). They go
 * with the page. Each answer comes a moment later, and a request the editor aborts ends there.
 */
function createVersions(): HistoryProvider & { follow(doc: JSONContent): void } {
  let current = sampleDocument();
  let made = 0;
  // Newest first, as the editor lists them; `at` both ways a host may give it.
  const kept: { entry: HistoryEntry; doc: JSONContent }[] = [
    {
      entry: {
        id: 'before-blocks',
        at: Date.now() - 60 * 60 * 1000,
        author: 'Chi Lê',
        reason: 'manual',
        name: 'Before the blocks',
      },
      doc: tourSoFar(12),
    },
    {
      entry: { id: 'automatic', at: daysAgo(1, 16, 40).toISOString(), author: 'Bình Trần', reason: 'automatic' },
      doc: tourSoFar(8),
    },
    {
      entry: { id: 'created', at: daysAgo(3, 9, 12).getTime(), author: 'An Nguyễn', reason: 'created' },
      doc: tourSoFar(2),
    },
  ];

  return {
    list: ({ signal }) => later(() => kept.map((version) => version.entry), signal),
    load: (id, { signal }) =>
      later(() => {
        const version = kept.find((each) => each.entry.id === id);
        if (!version) {
          throw new Error(`No version ${id}`);
        }
        return structuredClone(version.doc);
      }, signal),
    // The document as it is when asked: before a restore, what the restore replaces.
    checkpoint: ({ name, reason }) => {
      const doc = structuredClone(current);
      return later(() => {
        made += 1;
        kept.unshift({
          entry: { id: `kept-${made}`, at: new Date().toISOString(), author: 'An Nguyễn', reason, name },
          doc,
        });
      });
    },
    follow: (doc) => {
      current = doc;
    },
  };
}

/** The note's versions on the editor page, which follows its document (`follow`). */
export const versions = createVersions();

/** The editor page's host: the playground's, with the note's versions, so a note offers Version history. */
export const editorPageHost: EditorHost = { ...host, history: versions };

/** The editor's placeholder, in its language. */
export const placeholderIn = (language: string): string => (language === 'vi' ? 'Viết gì đó…' : 'Write something…');
