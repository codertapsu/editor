import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import type { EditorHost } from './models/editor-host.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { MediaKind } from './models/media-kind.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

/**
 * How often, at most, the notice of an upload says how far it has got: a
 * live region read out on every step of the bar would say little else.
 */
export const PROGRESS_NOTICE_MS = 250;

interface UploadsOptions {
  /** What the page lends the editor: its `upload` is read as each file goes. */
  host: EditorHost;
  /** The notice under the editor, where an upload says how far it has got. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/**
 * A file sent: the address the document stores for it, or why it did not
 * go, for a notice. Null when there is nothing to say: it was called off,
 * as the editor was taken out.
 */
export type SentFile = { src: string } | { error: string } | null;

/** What the editor's uploads offer the root. */
interface Uploads {
  /**
   * Uploads one file behind the notice under the editor ("Đang tải lên
   * ảnh.jpg… 45%"), as `kind`, and resolves once it is in, or not. Never
   * rejects. Without the host's `upload`, a local preview at once.
   */
  send: (file: File, kind: MediaKind) => Promise<SentFile>;
}

/**
 * "Đang tải lên ảnh.jpg… 45%": the notice of an upload, once its host
 * reports how far it has got, in whole percent and at most every
 * PROGRESS_NOTICE_MS. A step that comes sooner is shown once that time is
 * up, unless a later one replaced it. Nothing after `stop`.
 */
function progressNotice(name: string, latest: RefObject<UploadsOptions>) {
  let percent = 0;
  let shown: number | null = null;
  let shownAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const show = () => {
    timer = undefined;
    if (stopped || percent === shown) {
      return;
    }
    shown = percent;
    shownAt = Date.now();
    const { notify, translate } = latest.current;
    notify({
      text: translate.current('rich-editor.upload-progress', 'Uploading {{ name }}… {{ percent }}%', { name, percent }),
      undo: false,
    });
  };

  return {
    report: (fraction: number) => {
      if (stopped || !Number.isFinite(fraction)) {
        return;
      }
      percent = Math.floor(Math.min(1, Math.max(0, fraction)) * 100);
      const wait = shownAt + PROGRESS_NOTICE_MS - Date.now();
      if (wait <= 0) {
        show();
      } else {
        timer ??= setTimeout(show, wait);
      }
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

/**
 * The editor's uploads, through the host's `upload`: each is given what the
 * file goes in as, a signal, and a way to say how far it has got, which the
 * notice under the editor shows. Every upload still on its way is aborted
 * when the editor is taken out: nothing is left to put it in.
 */
export function useUploads(options: UploadsOptions): Uploads {
  const latest = useRef(options);
  latest.current = options;
  // The uploads on their way, each by its controller.
  const [live] = useState(() => new Set<AbortController>());

  const [uploads] = useState<Uploads>(() => ({
    send: async (file, kind) => {
      const upload = latest.current.host.upload;
      if (!upload) {
        // Without the host's upload service, a local preview only: it dies with the page.
        return { src: URL.createObjectURL(file) };
      }
      latest.current.notify({
        text: latest.current.translate.current('rich-editor.uploading', 'Uploading {{ name }}…', { name: file.name }),
        undo: false,
      });
      const controller = new AbortController();
      live.add(controller);
      const progress = progressNotice(file.name, latest);
      try {
        const src = await upload(file, { kind, signal: controller.signal, onProgress: progress.report });

        return controller.signal.aborted ? null : { src };
      } catch {
        // An upload called off may reject with anything: that is no failure.
        if (controller.signal.aborted) {
          return null;
        }
        const t = latest.current.translate.current;

        return {
          error: t('rich-editor.upload-failed', 'Could not upload {{ name }}. Try again.', { name: file.name }),
        };
      } finally {
        progress.stop();
        live.delete(controller);
      }
    },
  }));

  useEffect(
    () => () => {
      for (const controller of live) {
        controller.abort();
      }
      live.clear();
    },
    [live],
  );

  return uploads;
}
