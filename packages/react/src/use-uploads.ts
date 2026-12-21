import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, type Transaction } from '@tiptap/pm/state';
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';

import { DEFAULT_MAX_FILE_SIZE } from './editor-host.js';
import { insertImageSlide } from './editor/carousel.js';
import { formatFileSize } from './editor/file-size.js';
import { accepts, kindOf } from './editor/file-types.js';
import { insertBlock } from './editor/insert-block.js';
import { canPrepare, prepareImage } from './editor/prepare-image.js';
import { trackChanges, type TrackedChanges } from './editor/track-changes.js';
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
   * ảnh.jpg… 45%"), as `kind`, and resolves once it is in, or not. Never
   * rejects. Without the host's `upload`, a local preview at once. For a
   * replacement, which keeps its notice. A picture is made smaller first
   * (prepareImage). A file of a type the editor does not take as `kind`, or
   * larger than the host's limit as it would go, is not sent.
   */
  send: (file: File, kind: MediaKind) => Promise<SentFile>;
  /**
   * Puts files in as blocks, in their order, at `target`: each shown as a
   * card while it is made ready (a picture made smaller) and uploads
   * (UploadCards), or, without the host's `upload`, each a local preview at
   * once, as before. A file of a type the editor does not take, or larger
   * than the host's limit as it would go, stays out, and a notice names it;
   * the others go in.
   */
  insert: (files: readonly File[], target: UploadTarget) => void;
  /**
   * Puts pictures in as a carousel's new slides, after the slide the picker
   * was opened on and each after the one before: each uploaded in turn
   * behind the notice, as `send` does.
   */
  slides: (files: readonly File[], target: SlideTarget) => Promise<void>;
}

/**
 * A file going in through a card: what it goes in as, its upload, and what
 * became of it. `live` while it is made ready and on its way, `failed`
 * until Retry or Remove, `in` once its block went in, `gone` once called
 * off, removed or refused.
 */
interface Job {
  id: number;
  // The files that came with it, this one too.
  batch: Batch;
  // The file as it was picked, pasted or dropped: its name is the one the
  // card and the block show, and a picture's description.
  file: File;
  // The file that goes: `file` itself, or the picture made smaller from it;
  // null until it was (prepareImage). Retry sends it again as it is.
  ready: File | null;
  media: MediaKind;
  card: UploadCard;
  // Its upload while one is on its way, to call off.
  controller: AbortController | null;
  state: 'live' | 'failed' | 'in' | 'gone';
}

/**
 * Files picked, pasted or dropped together: their jobs, in their order, and
 * why those refused were, as the notice said it. A picture is measured only
 * once it was made smaller, after the others went in or not: its refusal is
 * said with the earlier ones, so none of them goes unnamed.
 */
interface Batch {
  jobs: Job[];
  said: string[];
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

/** Where `node` is in `doc`, by identity: a block just put in, which no step since rebuilt. */
function positionOf(doc: ProseMirrorNode, node: ProseMirrorNode): number | null {
  let found: number | null = null;
  doc.descendants((child, pos) => {
    if (found === null && child === node) {
      found = pos;
    }

    return found === null;
  });

  return found;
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
 * with its progress and Cancel, and Retry once it failed; a picture is made
 * smaller first (prepareImage, EditorHost.imagePolicy), the card saying so.
 * The block takes the card's place once the file is in, in one transaction,
 * and only while the editor takes edits. Files that came together go in in
 * their order, however their uploads finish; only the last is selected, as
 * a single file is, and the editor takes the focus back only if nothing
 * else took it meanwhile.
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
    /**
     * Why `file` may not go in as `media`, in a sentence for the notice;
     * null when it may. Checked before it goes, file by file: a picker's
     * filter is a hint the person can turn off, and a paste or a drop has
     * none. A picture or a video goes in as the picker's would (any
     * "image/*", any "video/*"); any other file must be one of the host's
     * `acceptedFileTypes`, when it gives them.
     */
    const refusedType = (file: File, media: MediaKind): string | null => {
      const accepted = media === 'file' ? (latest.current.host.acceptedFileTypes?.() ?? []) : [`${media}/*`];

      return accepts(file, accepted)
        ? null
        : t('rich-editor.upload-type-refused', "{{ name }} can't be added: this type of file isn't accepted.", {
            name: file.name,
          });
    };
    /**
     * Why `file` may not go, by its size, in a sentence that names it as
     * `name` (the picture as it was picked, for one made smaller); null when
     * it may. Measured as it would go: a picture once it was made smaller.
     * The server enforces the same limit, but the person would wait for the
     * whole file to travel first.
     */
    const refusedSize = (file: File, name = file.name): string | null => {
      const limit = latest.current.host.maxFileSize?.() ?? DEFAULT_MAX_FILE_SIZE;

      return file.size > limit
        ? t('rich-editor.upload-too-large', '{{ name }} is larger than {{ limit }}.', {
            name,
            limit: formatFileSize(limit),
          })
        : null;
    };
    // Whether a file uploaded as `media` is made smaller first (a picture
    // prepareImage may make something of): measured only once it was.
    const prepares = (file: File, media: MediaKind) => {
      const { upload, imagePolicy } = latest.current.host;

      return Boolean(upload) && media === 'image' && canPrepare(file, imagePolicy);
    };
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
    const isLast = (job: Job) => {
      const { jobs: all } = job.batch;

      return all.slice(all.indexOf(job) + 1).every((other) => other.state === 'gone' || other.state === 'failed');
    };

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

    /**
     * The picture made smaller (prepareImage), the card saying "Preparing…"
     * meanwhile, and measured then, as it will go: a 12 MB photo that
     * becomes 1.5 MB goes in under a 2 MB limit. Null if it may not go after
     * all (its card goes, and the notice names it with the others refused),
     * or if it was called off meanwhile.
     */
    const prepare = async (job: Job): Promise<File | null> => {
      job.card.setPhase('preparing');
      const ready = await prepareImage(job.file, latest.current.host.imagePolicy);
      if (job.state !== 'live') {
        return null;
      }
      const refused = refusedSize(ready, job.file.name);
      if (refused) {
        job.state = 'gone';
        takeAway(job);
        job.batch.said.push(refused);
        notify(job.batch.said.join(' '));

        return null;
      }
      job.ready = ready;

      return ready;
    };

    // Its upload, from the start: on the first go, made ready first, and on
    // Retry once it failed, as it was made ready.
    const start = async (job: Job) => {
      const upload = latest.current.host.upload;
      if (!upload || job.state === 'in' || job.state === 'gone') {
        return;
      }
      job.state = 'live';
      const ready = job.ready ?? (await prepare(job));
      if (!ready) {
        return;
      }
      const controller = new AbortController();
      job.controller = controller;
      job.card.setPhase('uploading');
      live.add(controller);
      try {
        const src = await upload(ready, {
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
    const insertLocal = (target: Editor, files: readonly { file: File; media: MediaKind }[], at: UploadTarget) => {
      if (!target.isEditable) {
        notify(t('rich-editor.not-editable-now', "This can't be edited right now."));

        return;
      }
      const nodes = files.map(({ file, media }) => blockOf(media, file, URL.createObjectURL(file)));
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

    // Uploads one file behind the notice under the editor (Uploads.send).
    const send = async (file: File, kind: MediaKind): Promise<SentFile> => {
      const prepared = prepares(file, kind);
      const refused = refusedType(file, kind) ?? (prepared ? null : refusedSize(file));
      if (refused) {
        return { error: refused };
      }
      const upload = latest.current.host.upload;
      if (!upload) {
        // Without the host's upload service, a local preview only: it dies with the page.
        return { src: URL.createObjectURL(file) };
      }
      notify(t('rich-editor.uploading', 'Uploading {{ name }}…', { name: file.name }));
      // On the list from the start, so that taking the editor out while the
      // picture is made smaller calls its upload off before it begins.
      const controller = new AbortController();
      live.add(controller);
      const progress = progressNotice(file.name, latest);
      try {
        // A picture made smaller first, and measured then, as it will go.
        const ready = prepared ? await prepareImage(file, latest.current.host.imagePolicy) : file;
        if (controller.signal.aborted) {
          return null;
        }
        const tooLarge = prepared ? refusedSize(ready, file.name) : null;
        if (tooLarge) {
          return { error: tooLarge };
        }
        const src = await upload(ready, { kind, signal: controller.signal, onProgress: progress.report });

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
    };

    /**
     * A carousel's new slides (Uploads.slides): each picture uploaded in
     * turn, then put in after the one before it (the first after the slide
     * the picker was opened on), selected, in one transaction, moved by
     * every change since the picker opened (a collaborator's rewrite of the
     * carousel too), and only while the editor takes edits. If the carousel
     * went meanwhile, the pictures go in on their own where it was, still in
     * their order. What did not go in, and how many went in on their own,
     * is said once they are all done.
     */
    const slides = async (files: readonly File[], target: SlideTarget) => {
      const said: string[] = [];
      let next = { carouselPos: target.carouselPos, index: target.index, anchor: target.anchor };
      // Once the carousel went: just after the last picture put in on its
      // own, followed from then on, so the next one goes after it.
      let alone: { pos: number; changes: TrackedChanges } | null = null;
      // How many went in on their own.
      let apart = 0;
      try {
        for (const file of files) {
          const sent = await send(file, 'image');
          const editor = editorNow();
          if (sent === null || !editor) {
            return;
          }
          if ('error' in sent) {
            said.push(sent.error);
            continue;
          }
          if (!editor.isEditable) {
            said.push(t('rich-editor.not-editable-now', "This can't be edited right now."));
            break;
          }
          const image = editor.schema.nodes['image']?.create({ src: sent.src, alt: file.name });
          if (!image) {
            continue;
          }
          const after = alone;
          let inCarousel = false;
          editor
            .chain()
            .command(({ tr }) => {
              if (after) {
                tr.insert(Math.min(after.changes.moves.map(after.pos, -1), tr.doc.content.size), image);
                tr.scrollIntoView();
              } else {
                inCarousel = insertImageSlide(tr, next, target.changes, image);
              }

              return true;
            })
            .run();
          if (inCarousel) {
            next = { ...next, index: next.index + 1, anchor: image };
          } else {
            apart += 1;
            after?.changes.stop();
            const pos = positionOf(editor.state.doc, image);
            alone = pos === null ? null : { pos: pos + image.nodeSize, changes: trackChanges(editor) };
          }
        }
      } finally {
        alone?.changes.stop();
      }
      if (apart === 1) {
        said.push(
          t('rich-editor.carousel-gone', 'The image slider went while the picture uploaded, so it went in on its own.'),
        );
      } else if (apart > 1) {
        said.push(
          t(
            'rich-editor.carousel-gone-several',
            'The image slider went while the pictures uploaded, so {{ count }} pictures went in on their own.',
            { count: apart },
          ),
        );
      }
      latest.current.notify(said.length > 0 ? { text: said.join(' '), undo: false } : null);
    };

    return {
      send,
      slides,
      insert: (files, at) => {
        const target = editorNow();
        if (!target) {
          return;
        }
        const said: string[] = [];
        const going = files.flatMap((file) => {
          const media = at.media ?? kindOf(file);
          // A picture made smaller first is measured once it was (prepare).
          const prepared = prepares(file, media);
          const refused = refusedType(file, media) ?? (prepared ? null : refusedSize(file));
          if (refused) {
            said.push(refused);
          }

          return refused ? [] : [{ file, media, prepared }];
        });
        if (said.length > 0) {
          notify(said.join(' '));
        }
        if (going.length === 0) {
          return;
        }
        if (!latest.current.host.upload) {
          insertLocal(target, going, at);

          return;
        }
        ids += 1;
        const batch: Batch = { jobs: [], said };
        const places: UploadCardPlace[] = [];
        const place = { group: ids, from: at.from, to: at.to, assoc: 1 as const, text: at.text };
        for (const { file, media, prepared } of going) {
          ids += 1;
          const job: Job = {
            id: ids,
            batch,
            file,
            ready: prepared ? null : file,
            media,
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
              media === 'image',
            ),
          };
          batch.jobs.push(job);
          jobs.set(job.id, job);
          places.push({
            ...place,
            id: job.id,
            dom: job.card.dom,
            type: at.into === 'carousel' && media === 'image' ? 'carousel' : media,
          });
        }
        target.view.dispatch(addCards(target.state.tr, places));
        for (const job of batch.jobs) {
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
