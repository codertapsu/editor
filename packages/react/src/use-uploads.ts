import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import type { TrackedChanges } from './editor/track-changes.js';
import { addCards, cardPlace, removeCard } from './editor/upload-cards.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { MediaKind } from './models/media-kind.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';
import type { UploadEngine } from './upload-engine.js';
import { loadUploadEngine } from './upload-engine-loader.js';

/** What the editor's uploads are lent by the root. */
export interface UploadsOptions {
  /** What the page lends the editor: its `upload` is read as each file goes. */
  host: EditorHost;
  /** The notice under the editor, where an upload says how far it has got. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  /** The editor's words in its language now. */
  translate: RefObject<EditorTranslate>;
  /** The host follows the files on their way (RichEditorProps.onPendingUploadsChange), or undefined. */
  onPendingUploadsChange?: (count: number, failed: number) => void;
}

/** One of the files on their way, as what sends it says what became of it (pendingFiles). */
export interface CountedFile {
  /** In, called off, removed or refused: on its way no more. Called again, it does nothing. */
  done: () => void;
  /** Whether its upload failed, and it waits for Retry or Remove; false once it is sent again. */
  setFailed: (failed: boolean) => void;
}

/**
 * A file sent: the address the document stores for it, with what the notice
 * under the editor says once it is in (`done`, naming it) and the file that
 * went (`file`: made smaller, or cleaned, it is not always the one picked),
 * or why it did not go, for a notice. Null when there is nothing to say: it
 * was called off, as the editor was taken out, or there is no upload
 * service to send it to (EditorHost.upload).
 */
export type SentFile = { src: string; done: string; file: File } | { error: string } | null;

/**
 * Where files that came together go in, and as what: the place the "+"
 * sheet was opened at, or the "/query" typed for them, which the first
 * block replaces if it is still there as typed (`text`; '' for none); where
 * the selection ended, for a paste; the point they were dropped at.
 */
export interface UploadTarget {
  /** What they go in as: the picker's kind; null for each file's own, by its type (a paste, a drop). */
  media: MediaKind | null;
  from: number;
  to: number;
  text: string;
  /** Pictures for a new image slider: the first to go in starts it, the others join it as slides. */
  into?: 'carousel';
}

/**
 * Where a carousel's new slides go: after `anchor`, the slide the picker was
 * opened on, at `index` of the carousel at `carouselPos`, each followed
 * through `changes` from the moment the picker opened.
 */
export interface SlideTarget {
  carouselPos: number;
  index: number;
  anchor: ProseMirrorNode;
  changes: TrackedChanges;
}

/** What the editor's uploads offer the root. */
interface Uploads {
  /**
   * Uploads one file behind the notice under the editor ("Đang tải lên
   * ảnh.jpg… 45%"), as `kind`, and hands what came of it (SentFile) to
   * `put`, which puts it in, or says why not, at once: so the file is
   * counted off those on their way only as it goes in. Resolves then; never
   * rejects unless `put` does. Nothing is handed on if the editor was taken
   * out before what sends files loaded. For a replacement, which keeps its
   * notice. A picture is made smaller first (prepareImage). A file of a type
   * the editor does not take as `kind`, or larger than the host's limit as
   * it would go, is not sent; nor is any file without the host's `upload`.
   */
  send: (file: File, kind: MediaKind, put: (sent: SentFile) => void) => Promise<void>;
  /**
   * Puts files in as blocks, in their order, at `target`: each shown as a
   * card while it is made ready (a picture made smaller) and uploads
   * (UploadCards). A file of a type the editor does not take, or larger
   * than the host's limit as it would go, stays out, and a notice names it;
   * the others go in. Without the host's `upload`, none does.
   */
  insert: (files: readonly File[], target: UploadTarget) => void;
  /**
   * Puts pictures in as a carousel's new slides, after the slide the picker
   * was opened on and each after the one before: each uploaded in turn
   * behind the notice, as `send` does.
   */
  slides: (files: readonly File[], target: SlideTarget) => Promise<void>;
  /** How many files are on their way now (pendingFiles), for the handle's pendingUploads(). */
  pending: () => number;
}

/**
 * The files on their way into the document, each from the moment its place
 * is held, before what sends it has loaded, until it is in, called off,
 * removed or refused: a failed one too, as it waits for Retry or Remove.
 * `hold` counts files in, each to be counted off once (CountedFile). `tell`
 * hears the number, and how many of them failed, once the change that moved
 * either is over, so that files counted in or off together move it once,
 * and only when it moved.
 */
function pendingFiles(tell: (count: number, failed: number) => void) {
  const files = new Set<CountedFile>();
  // Those of them that failed.
  const failed = new Set<CountedFile>();
  let told = { count: 0, failed: 0 };
  // Read once the change is over: the first to run says where it ended.
  const changed = () =>
    queueMicrotask(() => {
      if (files.size !== told.count || failed.size !== told.failed) {
        told = { count: files.size, failed: failed.size };
        tell(told.count, told.failed);
      }
    });

  return {
    count: () => files.size,
    hold: (count: number): CountedFile[] => {
      const held = Array.from({ length: count }, () => {
        const file: CountedFile = {
          done: () => {
            failed.delete(file);
            if (files.delete(file)) {
              changed();
            }
          },
          setFailed: (now) => {
            failed[now ? 'add' : 'delete'](file);
            changed();
          },
        };
        files.add(file);

        return file;
      });
      changed();

      return held;
    },
    // The editor is taken out: none of them is on its way any more.
    clear: () => {
      files.clear();
      failed.clear();
      changed();
    },
  };
}

/**
 * The editor's uploads, through the host's `upload`. Without one, no file
 * goes in at all: the editor keeps no file it cannot send.
 *
 * Here, in the editor's first load, is only what must answer at once: a
 * paste or a drop of files is taken at once (MediaDrop), and the place the
 * files go to is held there from then on (UploadCards), followed through
 * every change. All the rest loads with the first file that goes
 * (UploadEngine, loadUploadEngine): the checks that refuse a file by its
 * type or its size, the cards, what makes a picture smaller, the uploads,
 * and the blocks put in. So a refusal, and a card, show a moment after the
 * first paste. If what sends files cannot be loaded, the notice under the
 * editor says the files did not upload, and the next file loads it again.
 *
 * Every upload still on its way, and every file still waiting for what
 * sends it, is called off when the editor is taken out: nothing is left to
 * put it in.
 *
 * The host is told how many files are on their way (pendingFiles), from the
 * moment their place is held until each is in, or not, so that it can hold
 * its Save back while what it would save misses them, and how many of them
 * failed, so that it can say what to do instead of waiting.
 */
export function useUploads(editor: Editor | null, options: UploadsOptions): Uploads {
  const latest = useRef(options);
  latest.current = options;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  // The uploads on their way, and the files waiting for what sends them, each by its controller.
  const [live] = useState(() => new Set<AbortController>());
  // What sends files, once it has loaded, made for this editor.
  const engine = useRef<UploadEngine | null>(null);
  // The files on their way, for the host.
  const [pending] = useState(() =>
    pendingFiles((count, failed) => latest.current.onPendingUploadsChange?.(count, failed)),
  );

  const [uploads] = useState<Uploads>(() => {
    // Each card's id, and each held place's, in this editor.
    let ids = 0;
    const nextId = () => (ids += 1);
    const t: EditorTranslate = (key, english, values) => latest.current.translate.current(key, english, values);
    const notify = (text: string) => latest.current.notify({ text, undo: false });
    // The editor, while there is one to put files in.
    const editorNow = () => {
      const now = editorRef.current;

      return now && !now.isDestroyed ? now : null;
    };

    // It, loaded with the first file that goes; null when that load failed.
    const sender = (): Promise<UploadEngine | null> =>
      engine.current
        ? Promise.resolve(engine.current)
        : loadUploadEngine().then(
            (create) => (engine.current ??= create({ latest, editorNow, live, nextId, t, notify })),
            () => null,
          );
    // It, for files that wait for it: on the list of uploads on their way
    // meanwhile, as one is, so that taking the editor out while it loads
    // calls them off before they begin (false then).
    const senderFor = async (): Promise<UploadEngine | null | false> => {
      const waiting = new AbortController();
      live.add(waiting);
      const loaded = await sender();
      live.delete(waiting);

      return waiting.signal.aborted ? false : loaded;
    };
    const failed = (file: File) =>
      t('rich-editor.upload-failed', 'Could not upload {{ name }}. Try again.', { name: file.name });

    return {
      send: async (file, kind, put) => {
        // On its way until it is in, or not.
        const [counted] = pending.hold(1);
        try {
          const loaded = await senderFor();
          if (loaded === false) {
            return;
          }
          const sent = loaded ? await loaded.send(file, kind) : { error: failed(file) };
          // Counted off, then put in, in one go, as an insert's block is: the
          // host hears of it once it is in.
          counted.done();
          put(sent);
        } finally {
          counted.done();
        }
      },
      slides: async (files, target) => {
        // Each on its way until it is in, or not: the engine counts each
        // off as it goes in, or not, and those left go here.
        const counted = pending.hold(files.length);
        try {
          const loaded = await senderFor();
          if (loaded === false) {
            return;
          }
          if (loaded) {
            await loaded.slides(files, target, counted);
          } else {
            notify(files.map(failed).join(' '));
          }
        } finally {
          for (const one of counted) {
            one.done();
          }
        }
      },
      insert: (files, at) => {
        const target = editorNow();
        // Nothing to send them to: the editor takes no files (EditorHost.upload).
        if (!target || !latest.current.host.upload || files.length === 0) {
          return;
        }
        // Their place, held from now on, and followed as a card's is, until
        // their cards take it; and the selection as they came, now, since
        // the person may type on while what sends them loads.
        const held = nextId();
        const since = target.state.selection;
        target.view.dispatch(
          addCards(target.state.tr, [
            {
              id: held,
              group: held,
              dom: null,
              type: at.into === 'carousel' ? 'carousel' : (at.media ?? 'file'),
              from: at.from,
              to: at.to,
              assoc: 1,
              text: at.text,
            },
          ]),
        );
        // On their way from their held place on: the engine counts each off
        // once it is in, called off, removed or refused.
        const counted = pending.hold(files.length);
        void senderFor().then((loaded) => {
          if (loaded) {
            loaded.insert(files, at, held, since, counted);

            return;
          }
          for (const one of counted) {
            one.done();
          }
          const now = editorNow();
          if (now && cardPlace(now.state, held)) {
            now.view.dispatch(removeCard(now.state.tr, held));
          }
          if (loaded === null) {
            notify(files.map(failed).join(' '));
          }
        });
      },
      pending: pending.count,
    };
  });

  useEffect(
    () => () => {
      for (const controller of live) {
        controller.abort();
      }
      live.clear();
      engine.current?.destroy();
      pending.clear();
    },
    [live, pending],
  );

  return uploads;
}
