import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, type Transaction } from '@tiptap/pm/state';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import { insertBlock } from './editor/insert-block.js';
import { UploadCard } from './editor/upload-card.js';
import { addCards, cardPlace, landCard, removeCard } from './editor/upload-cards.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { MediaKind } from './models/media-kind.model.js';
import type { UploadCardPlace } from './models/upload-card-place.model.js';
import type { UploadCardWords } from './models/upload-card-words.model.js';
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

/**
 * Where files that came together go in, and as what: the place the "+"
 * sheet was opened at, or the "/query" typed for them, which the first
 * block replaces if it is still there as typed (`text`; '' for none).
 */
export interface UploadTarget {
  media: MediaKind;
  from: number;
  to: number;
  text: string;
  /** Pictures for a new image slider: the first to go in starts it, the others join it as slides. */
  into?: 'carousel';
}

/** What the editor's uploads offer the root. */
interface Uploads {
  /**
   * Uploads one file behind the notice under the editor ("Đang tải lên
   * ảnh.jpg… 45%"), as `kind`, and resolves once it is in, or not. Never
   * rejects. Without the host's `upload`, a local preview at once. For a
   * carousel's new slide and a replacement, which keep their notice.
   */
  send: (file: File, kind: MediaKind) => Promise<SentFile>;
  /**
   * Puts files in as blocks, in their order, at `target`: each shown as a
   * card while it uploads (UploadCards), or, without the host's `upload`,
   * each a local preview at once, as before.
   */
  insert: (files: readonly File[], target: UploadTarget) => void;
}

/**
 * A file going in through a card: what it goes in as, its upload, and what
 * became of it. `live` while on its way, `failed` until Retry or Remove,
 * `in` once its block went in, `gone` once called off or removed.
 */
interface Job {
  id: number;
  // The jobs of the files that came with it, this one's too, in their order.
  group: Job[];
  file: File;
  media: MediaKind;
  card: UploadCard;
  // Its upload while one is on its way, to call off.
  controller: AbortController | null;
  state: 'live' | 'failed' | 'in' | 'gone';
}

/** Nothing else has focus: the page has none, or this editor (its own controls too) has it. */
function focusFree(dom: HTMLElement): boolean {
  const active = dom.ownerDocument.activeElement;

  return !active || active === dom.ownerDocument.body || Boolean(dom.closest('.zre')?.contains(active));
}

/** The block a file goes in as, at the address it was given: a picture's description is its name. */
function blockOf(media: MediaKind, file: File, src: string): JSONContent {
  if (media === 'image') {
    return { type: 'image', attrs: { src, alt: file.name } };
  }
  if (media === 'video') {
    return { type: 'video', attrs: { src } };
  }

  return { type: 'file', attrs: { src, name: file.name, size: file.size, format: file.name.split('.').pop() ?? '' } };
}

/** What a block put in at `place` replaces: its "/query" if that is still there as typed, else nothing. */
function placeRange(
  doc: ProseMirrorNode,
  place: Pick<UploadCardPlace, 'from' | 'to' | 'text'>,
): { from: number; to: number } {
  const to = Math.min(place.to, doc.content.size);
  const typed = place.text !== '' && place.from < to && doc.textBetween(place.from, to) === place.text;

  return { from: typed ? place.from : to, to };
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
 * file goes in as, a signal, and a way to say how far it has got.
 *
 * An insert shows each file as a card where its block will go (UploadCards),
 * with its progress and Cancel, and Retry once it failed; the block takes
 * the card's place once the file is in, in one transaction, and only while
 * the editor takes edits. Files that came together go in in their order,
 * however their uploads finish; only the last is selected, as a single file
 * is, and the editor takes the focus back only if nothing else took it
 * meanwhile.
 *
 * A carousel's new slide and a replacement keep the notice under the
 * editor, which says how far they have got (`send`).
 *
 * Every upload still on its way is aborted when the editor is taken out:
 * nothing is left to put it in.
 */
export function useUploads(editor: Editor | null, options: UploadsOptions): Uploads {
  const latest = useRef(options);
  latest.current = options;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  // The uploads on their way, each by its controller.
  const [live] = useState(() => new Set<AbortController>());
  // The files going in through a card, by the card's id.
  const [jobs] = useState(() => new Map<number, Job>());

  const [uploads] = useState<Uploads>(() => {
    let ids = 0;
    const t: EditorTranslate = (key, english, values) => latest.current.translate.current(key, english, values);
    const notify = (text: string) => latest.current.notify({ text, undo: false });
    // The editor, while there is one to put files in.
    const editorNow = () => {
      const now = editorRef.current;

      return now && !now.isDestroyed ? now : null;
    };

    // What a card says, in the editor's language now: read again on each language change.
    const cardWords = (name: string): UploadCardWords => ({
      uploading: t('rich-editor.uploading', 'Uploading {{ name }}…', { name }),
      preparing: t('rich-editor.upload-preparing', 'Preparing…'),
      failed: t('rich-editor.upload-error', "Couldn't upload."),
      cancel: t('rich-editor.upload-cancel', 'Cancel'),
      retry: t('rich-editor.retry', 'Retry'),
      remove: t('rich-editor.upload-remove', 'Remove'),
    });

    // The card goes, its preview's URL with it; the editor takes the focus
    // back if the card had it.
    const takeAway = (job: Job) => {
      jobs.delete(job.id);
      job.card.release();
      const target = editorNow();
      if (target && cardPlace(target.state, job.id)) {
        target.view.dispatch(removeCard(target.state.tr, job.id));
      }
      job.card.destroy();
    };

    // Cancel, while it uploads, and Remove, once it failed.
    const callOff = (job: Job) => {
      if (job.state === 'in' || job.state === 'gone') {
        return;
      }
      job.state = 'gone';
      job.controller?.abort();
      takeAway(job);
    };

    // Whether no file after this one, of those that came with it, went in or
    // still may (failed ones wait for a person): the last is the one selected.
    const isLast = (job: Job) =>
      job.group.slice(job.group.indexOf(job) + 1).every((other) => other.state === 'gone' || other.state === 'failed');

    /**
     * The file is in: its block takes the card's place, in one transaction,
     * at the card's place now (were the card gone, where the selection is),
     * as the "+" sheet's blocks go in (insertBlock), the "/query" typed for
     * it replaced if it is still there. Selected if it is the last of those
     * that came with it; otherwise the selection stays where it was. Only
     * while the editor takes edits: otherwise the card goes, and a notice
     * says why.
     */
    const land = (job: Job, src: string) => {
      const target = editorNow();
      if (!target) {
        return;
      }
      job.state = 'in';
      if (!target.isEditable) {
        takeAway(job);
        notify(t('rich-editor.not-editable-now', "This can't be edited right now."));

        return;
      }
      const { state } = target;
      const place = cardPlace(state, job.id);
      const range = place ? placeRange(state.doc, place) : { from: state.selection.to, to: state.selection.to };
      const node = blockOf(job.media, job.file, src);
      const carousel = place?.type === 'carousel';
      // Selected once in, so its row is there with no keyboard (a block
      // selected whole asks for none), and the editor focused again: on a
      // phone the "+" sheet took focus. Not if something else took it while
      // the file uploaded (another field): then nothing scrolls or moves
      // focus.
      const free = focusFree(target.view.dom);
      const select = isLast(job);
      const before = state.selection;
      const put = (tr: Transaction, pos: number) => {
        const block = tr.doc.nodeAt(pos);
        const slide = carousel ? block?.firstChild : null;
        const slideAt = { from: pos + 1, to: pos + 1 + (slide?.nodeSize ?? 0) };
        landCard(tr, job.id, { from: pos, to: pos + (block?.nodeSize ?? 0), ...(slide ? { slide: slideAt } : {}) });
        if (select) {
          tr.setSelection(NodeSelection.create(tr.doc, slide ? slideAt.from : pos));
          if (free) {
            tr.scrollIntoView();
          }
        } else {
          tr.setSelection(before.map(tr.doc, tr.mapping));
        }
      };
      job.card.release();
      insertBlock(
        target.chain().deleteRange(range),
        carousel ? { type: 'carousel', content: [node] } : node,
        put,
        range.from,
      ).run();
      jobs.delete(job.id);
      if (cardPlace(target.state, job.id)) {
        // Refused (the schema the editor may write is older now): nothing went in.
        target.view.dispatch(removeCard(target.state.tr, job.id));
      } else if (select && free) {
        target.commands.focus();
      }
      job.card.destroy();
    };

    // Its upload, from the start: on the first go, and on Retry once it failed.
    const start = async (job: Job) => {
      const upload = latest.current.host.upload;
      if (!upload || job.state === 'in' || job.state === 'gone') {
        return;
      }
      const controller = new AbortController();
      job.controller = controller;
      job.state = 'live';
      job.card.setPhase('uploading');
      live.add(controller);
      try {
        const src = await upload(job.file, {
          kind: job.media,
          signal: controller.signal,
          onProgress: (fraction) => {
            if (!controller.signal.aborted) {
              job.card.setProgress(fraction);
            }
          },
        });
        if (!controller.signal.aborted && job.state === 'live') {
          land(job, src);
        }
      } catch {
        // An upload called off may reject with anything: that is no failure.
        if (!controller.signal.aborted && job.state === 'live') {
          job.state = 'failed';
          job.card.setPhase('failed');
        }
      } finally {
        live.delete(controller);
        if (job.controller === controller) {
          job.controller = null;
        }
      }
    };

    /**
     * Without the host's upload service, as before: each file a local
     * preview (it dies with the page), at once and in its order, the last
     * one selected; the editor focused again unless something else took
     * the focus.
     */
    const insertLocal = (target: Editor, files: readonly File[], at: UploadTarget) => {
      if (!target.isEditable) {
        notify(t('rich-editor.not-editable-now', "This can't be edited right now."));

        return;
      }
      const nodes = files.map((file) => blockOf(at.media, file, URL.createObjectURL(file)));
      const range = placeRange(target.state.doc, at);
      const free = focusFree(target.view.dom);
      const select = (tr: Transaction, pos: number) => {
        tr.setSelection(NodeSelection.create(tr.doc, pos));
        if (free) {
          tr.scrollIntoView();
        }
      };
      let chain = target.chain().deleteRange(range);
      if (at.into === 'carousel' && at.media === 'image') {
        // A new carousel, the pictures its slides, the last one selected.
        chain = insertBlock(
          chain,
          { type: 'carousel', content: nodes },
          (tr, pos) => {
            const carousel = tr.doc.nodeAt(pos);
            const last = carousel?.lastChild;
            select(tr, carousel && last ? pos + 1 + carousel.content.size - last.nodeSize : pos + 1);
          },
          range.from,
        );
      } else {
        // Each after the one before: where the selection, on that one, ends.
        nodes.forEach((node, index) => {
          chain = insertBlock(chain, node, select, index === 0 ? range.from : undefined);
        });
      }
      if (chain.run() && free) {
        target.commands.focus();
      }
    };

    return {
      send: async (file, kind) => {
        const upload = latest.current.host.upload;
        if (!upload) {
          // Without the host's upload service, a local preview only: it dies with the page.
          return { src: URL.createObjectURL(file) };
        }
        notify(t('rich-editor.uploading', 'Uploading {{ name }}…', { name: file.name }));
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

          return {
            error: t('rich-editor.upload-failed', 'Could not upload {{ name }}. Try again.', { name: file.name }),
          };
        } finally {
          progress.stop();
          live.delete(controller);
        }
      },

      insert: (files, at) => {
        const target = editorNow();
        if (!target || files.length === 0) {
          return;
        }
        if (!latest.current.host.upload) {
          insertLocal(target, files, at);

          return;
        }
        ids += 1;
        const group: Job[] = [];
        const places: UploadCardPlace[] = [];
        const place = {
          group: ids,
          type: at.into === 'carousel' && at.media === 'image' ? 'carousel' : at.media,
          from: at.from,
          to: at.to,
          text: at.text,
        };
        for (const file of files) {
          ids += 1;
          const job: Job = {
            id: ids,
            group,
            file,
            media: at.media,
            controller: null,
            state: 'live',
            card: new UploadCard(
              target.view,
              file,
              () => cardWords(file.name),
              {
                cancel: () => callOff(job),
                retry: () => {
                  if (job.state === 'failed') {
                    void start(job);
                  }
                },
                remove: () => callOff(job),
              },
              at.media === 'image' && file.type.startsWith('image/'),
            ),
          };
          group.push(job);
          jobs.set(job.id, job);
          places.push({ ...place, id: job.id, dom: job.card.dom });
        }
        target.view.dispatch(addCards(target.state.tr, places));
        for (const job of group) {
          void start(job);
        }
      },
    };
  });

  useEffect(
    () => () => {
      for (const controller of live) {
        controller.abort();
      }
      live.clear();
      for (const job of jobs.values()) {
        job.state = 'gone';
        job.card.destroy();
      }
      jobs.clear();
    },
    [live, jobs],
  );

  return uploads;
}
