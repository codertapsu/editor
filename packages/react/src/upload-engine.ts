import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, type Selection, type Transaction } from '@tiptap/pm/state';
import type { RefObject } from 'react';

import { DEFAULT_MAX_FILE_SIZE } from './editor-host.js';
import { insertImageSlide } from './editor/carousel.js';
import { formatFileSize } from './editor/file-size.js';
import { accepts, fileType, kindOf, withFileType } from './editor/file-types.js';
import { insertBlock } from './editor/insert-block.js';
import { movieWithoutLocation } from './editor/movie-location.js';
import { mediaTypeOf, MOVIE_TYPE } from './editor/picture-type.js';
import { canPrepare, canShrink, prepareImage } from './editor/prepare-image.js';
import { trackChanges, type TrackedChanges } from './editor/track-changes.js';
import { drawCards, landCard } from './editor/upload-card-spots.js';
import { UploadCard } from './editor/upload-card.js';
import { addCards, cardPlace, removeCard } from './editor/upload-cards.js';
import type { MediaKind } from './models/media-kind.model.js';
import type { UploadCardPlace } from './models/upload-card-place.model.js';
import type { UploadCardWords } from './models/upload-card-words.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';
import type { CountedFile, SentFile, SlideTarget, UploadsOptions, UploadTarget } from './use-uploads.js';

/**
 * How often, at most, the notice of an upload says how far it has got: a
 * live region read out on every step of the bar would say little else.
 */
export const PROGRESS_NOTICE_MS = 250;

// How many pictures are made ready at once, at most (prepareImage): each is
// decoded whole, a 12-megapixel photo taking some 48 MB as a bitmap, and
// drawn on a canvas, so twenty photos picked together and made ready all at
// once would take more memory than a phone gives a tab. The others wait
// their turn, in the order they came; their uploads, once they are ready,
// still go side by side.
const PREPARED_AT_ONCE = 2;
// A picture that may come out smaller is measured against the host's limit
// once it was made ready, but one larger than this many times the limit,
// or than LARGEST_PICTURE, whichever is more, is refused at once, never
// read or decoded: nothing that large would be worth the memory.
const CEILING_TIMES = 10;
const LARGEST_PICTURE = 64 * 1024 * 1024;

/** What sends files shares with the hook that loaded it (useUploads). */
export interface UploadEngineContext {
  /** The hook's options now: the host, the notice under the editor, the editor's words. */
  latest: RefObject<UploadsOptions>;
  /** The editor, while there is one to put files in. */
  editorNow: () => Editor | null;
  /** The uploads on their way, each by its controller, all called off when the editor is taken out. */
  live: Set<AbortController>;
  /** A new id for a card, unique in the editor, as the places the hook holds have. */
  nextId: () => number;
  /** The editor's words in its language now. */
  t: EditorTranslate;
  /** Says `text` under the editor, with no button. */
  notify: (text: string) => void;
}

/** What sends files, once it has loaded: what useUploads hands each file to. */
export interface UploadEngine {
  /**
   * Files that came together, put in at `target` (Uploads.insert): each
   * checked, refused ones named in a notice, and the others shown as cards
   * where the hook held their place (`held`, in UploadCards), in its order
   * among the cards there, then made ready and uploaded, each block in
   * once its file is. Only while the editor takes edits: otherwise the
   * place goes, and a notice says why. `since` is the selection as they
   * came, taken then by the hook: the last is selected once in only while
   * the selection is still that one. `counted` are the files, in their order,
   * as those on their way (useUploads): each is counted off once it is in,
   * called off, removed or refused, and marked while it has failed.
   */
  insert: (
    files: readonly File[],
    target: UploadTarget,
    held: number,
    since: Selection,
    counted: readonly CountedFile[],
  ) => void;
  /** One file uploaded behind the notice under the editor (Uploads.send). */
  send: (file: File, kind: MediaKind) => Promise<SentFile>;
  /**
   * A carousel's new slides, each uploaded in turn (Uploads.slides), and
   * counted off those on their way (`counted`, in their order) as it goes
   * in, or not.
   */
  slides: (files: readonly File[], target: SlideTarget, counted: readonly CountedFile[]) => Promise<void>;
  /** Once the editor is taken out: every card goes, its preview's URL with it. */
  destroy: () => void;
}

/**
 * A file going in through a card: what it goes in as, its upload, and what
 * became of it.
 */
interface Job {
  /** Its card's, in the cards' place (UploadCards). */
  id: number;
  /** The files that came with it, this one too. */
  batch: Batch;
  /**
   * The file as it was picked, pasted or dropped: its name is the one the
   * card and the block show, and a picture's description.
   */
  file: File;
  /**
   * The file that goes: `file` itself, or the picture made ready from it,
   * smaller and without where it was taken (only cleaned, sent as a file);
   * null until it was (prepareImage). Retry sends it again as it is.
   */
  ready: File | null;
  /** What it goes in as. */
  media: MediaKind;
  /** Its card, where its block will go. */
  card: UploadCard;
  /** Its upload while one is on its way, to call off. */
  controller: AbortController | null;
  /**
   * `live` while it is made ready and on its way, `failed` until Retry or
   * Remove, `in` once its block went in, `gone` once called off, removed or
   * refused.
   */
  state: 'live' | 'failed' | 'in' | 'gone';
  /**
   * It among the files on their way (useUploads): counted off once it is in
   * or gone. A failed one still is, as it waits for Retry or Remove, and is
   * marked as failed meanwhile.
   */
  counted: CountedFile;
}

/**
 * Files picked, pasted or dropped together. A picture is measured only once
 * it was made smaller, after the others went in or not: its refusal is said
 * with the earlier ones, so none of them goes unnamed.
 */
interface Batch {
  /** Their jobs, in their order. */
  jobs: Job[];
  /** Why those refused were, as the notice said it. */
  said: string[];
  /**
   * The selection as they came, followed through the blocks of theirs that
   * went in since: another once someone typed on, or went elsewhere, and
   * then none of them takes it.
   */
  since: Selection;
}

/** Nothing else has focus: the page has none, or this editor (its own controls too) has it. */
function focusFree(dom: HTMLElement): boolean {
  const active = dom.ownerDocument.activeElement;

  return !active || active === dom.ownerDocument.body || Boolean(dom.closest('.zre')?.contains(active));
}

/**
 * The block a file goes in as, at the address it was given: a picture's
 * description is the name it was picked with; a file's name, size and
 * format are those of the file that went (`sent`), which, cleaned, may be
 * smaller than the one picked.
 */
function blockOf(media: MediaKind, picked: File, sent: File, src: string): JSONContent {
  if (media === 'image') {
    return { type: 'image', attrs: { src, alt: picked.name } };
  }
  if (media === 'video') {
    return { type: 'video', attrs: { src } };
  }

  return { type: 'file', attrs: { src, name: sent.name, size: sent.size, format: sent.name.split('.').pop() ?? '' } };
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
 * What sends files, made once for each editor with what it shares with its
 * hook (useUploads), in a chunk of its own, loaded with the first file that
 * goes (loadUploadEngine): the checks that refuse a file, the cards
 * (UploadCard), what makes a picture smaller and takes out of it where it
 * was taken (prepareImage), the uploads, and the blocks put in.
 *
 * Each file is checked as it comes, a picker's filter being a hint the
 * person can turn off, and a paste or a drop having none: its type, and its
 * size as it would go, a picture once it was made ready, and a picture
 * whose location could not be taken out of it. A card's file is made
 * ready, then uploaded through the host's `upload`, given what it goes
 * in as, a signal, and a way to say how far it has got; its block takes the
 * card's place once it is in, in one transaction, and only while the editor
 * takes edits. Files that came together go in in their order, however their
 * uploads finish; only the last is selected, as a single file is, and the
 * editor takes the focus back only if nothing else took it meanwhile.
 *
 * A carousel's new slides and a replacement keep the notice under the
 * editor, which says how far they have got (`send`, `slides`).
 */
export function createUploadEngine(context: UploadEngineContext): UploadEngine {
  const { latest, editorNow, live, nextId, t, notify } = context;
  // The files going in through a card, by the card's id.
  const jobs = new Map<number, Job>();

  /**
   * Why `file` may not go in as `media`, in a sentence for the notice;
   * null when it may. A picture or a video goes in as the picker's would
   * (any "image/*", any "video/*"); any other file must be one of the
   * host's `acceptedFileTypes`, when it gives them.
   */
  const refusedType = (file: File, media: MediaKind): string | null => {
    const accepted = media === 'file' ? (latest.current.host.acceptedFileTypes?.() ?? []) : [`${media}/*`];

    return accepts(file, accepted)
      ? null
      : t('rich-editor.upload-type-refused', "{{ name }} can't be added: this type of file isn't accepted.", {
          name: file.name,
        });
  };
  // The host's limit now, and why a file may not go past it, naming it as `name`.
  const limitNow = () => latest.current.host.maxFileSize?.() ?? DEFAULT_MAX_FILE_SIZE;
  const tooLarge = (name: string, limit: number) =>
    t('rich-editor.upload-too-large', '{{ name }} is larger than {{ limit }}.', {
      name,
      limit: formatFileSize(limit),
    });
  /**
   * Why `file` may not go, by its size, in a sentence that names it as
   * `name` (the picture as it was picked, for one made smaller); null when
   * it may. The server enforces the same limit, but the person would wait
   * for the whole file to travel first.
   */
  const refusedSize = (file: File, name = file.name): string | null => {
    const limit = limitNow();

    return file.size > limit ? tooLarge(name, limit) : null;
  };
  /**
   * Why a picture may not go: where it was taken could not be taken out of
   * it, nor could it be encoded again (prepareImage, ImagePolicy.unreadable).
   */
  const refusedLocation = (name: string): string =>
    t(
      'rich-editor.upload-location-refused',
      "{{ name }} can't be added: the location saved in it couldn't be removed.",
      {
        name,
      },
    );
  // Whether a file may be made ready first: while the host's policy is on.
  // Its bytes then say what it is (typeOf): a picture, made smaller or, sent
  // as a file, only cleaned; or a movie, only cleaned. Anything else goes as
  // it is (`readies`). And whether it may come out smaller (canShrink):
  // measured only once it was made ready, then, rather than at once too.
  const prepares = () => latest.current.host.imagePolicy !== false;
  const readies = (file: File, type: string) =>
    type === MOVIE_TYPE || canPrepare(file, latest.current.host.imagePolicy, type);
  const shrinks = (file: File, media: MediaKind) =>
    media === 'image' && canShrink(file, latest.current.host.imagePolicy);
  /**
   * The type `file`, going in as `media`, is made ready as (`made`): what
   * its first bytes say, its container's signature (mediaTypeOf),
   * whatever type it came with, or none, and whatever its name. So a JPEG
   * that came as a GIF or an SVG loses where it was taken as any JPEG does,
   * a GIF named as a JPEG goes as it is, still moving, and a photo sent as
   * a file is cleaned (a ".HIF" photo, a "scan" with no extension). Where
   * its bytes say nothing, a picture's own type (fileType), so that one the
   * editor cannot read fails closed, and a file's none: it goes as it is.
   */
  const typeOf = async (file: File, media: MediaKind): Promise<string> =>
    (await mediaTypeOf(file)) || (media === 'image' ? fileType(file) : '');
  /**
   * `file`, going in as `media`, made ready as `type`: a picture sent as a
   * file is only cleaned, never made smaller, and so is a movie, always.
   */
  const made = (file: File, media: MediaKind, type: string) =>
    type === MOVIE_TYPE
      ? movieWithoutLocation(file)
      : prepareImage(file, latest.current.host.imagePolicy, { type, shrink: media !== 'file' });
  /**
   * Why `file`, going in as `media`, may not go by its size, known at once:
   * past the host's limit; or, for a picture that may come out smaller,
   * measured as it will go once it is ready, past CEILING_TIMES the limit
   * (or LARGEST_PICTURE, whichever is more).
   */
  const refusedSizeNow = (file: File, media: MediaKind): string | null => {
    if (!shrinks(file, media)) {
      return refusedSize(file);
    }
    const limit = limitNow();

    return file.size > Math.max(CEILING_TIMES * limit, LARGEST_PICTURE) ? tooLarge(file.name, limit) : null;
  };

  // How many pictures are made ready now, and those waiting their turn.
  let preparing = 0;
  const waiting: (() => void)[] = [];
  /**
   * A picture made ready (`make`, prepareImage) in its turn: at once while
   * fewer than PREPARED_AT_ONCE are, else once one before it is done, its
   * turn handed on. Null, and not made ready at all, if it is no longer
   * `wanted` by then: called off, or the editor taken out.
   */
  const inTurn = async (wanted: () => boolean, make: () => Promise<File | null>): Promise<File | null> => {
    if (preparing < PREPARED_AT_ONCE) {
      preparing += 1;
    } else {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    try {
      return wanted() ? await make() : null;
    } finally {
      const next = waiting.shift();
      if (next) {
        next();
      } else {
        preparing -= 1;
      }
    }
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

  // The card goes, its preview's URL with it, and its file is no longer on
  // its way; the editor takes the focus back if the card had it.
  const takeAway = (job: Job) => {
    jobs.delete(job.id);
    job.counted.done();
    job.card.release();
    const target = editorNow();
    if (target && cardPlace(target.state, job.id)) {
      target.view.dispatch(removeCard(target.state.tr, job.id));
    }
    job.card.destroy();
  };

  // Cancel, while it is made ready or uploads, and Remove, once it failed.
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
   * that came with it, and the selection is still the one they came with
   * (Batch.since): one that moved since, as someone typed on, or went
   * elsewhere, stays where it is, so that a sentence typed while the file
   * uploaded is not cut in two. Only while the editor takes edits:
   * otherwise the card goes, and a notice says why.
   */
  const land = (job: Job, src: string) => {
    const target = editorNow();
    if (!target) {
      return;
    }
    job.state = 'in';
    // Off the files on their way before its block goes in: whoever reads
    // the count as the document changes finds the two agree.
    job.counted.done();
    if (!target.isEditable) {
      takeAway(job);
      notify(t('rich-editor.not-editable-now', "This can't be edited right now."));

      return;
    }
    const { state } = target;
    const place = cardPlace(state, job.id);
    const range = place ? placeRange(state.doc, place) : { from: state.selection.to, to: state.selection.to };
    const node = blockOf(job.media, job.file, job.ready ?? job.file, src);
    const carousel = place?.type === 'carousel';
    // Selected once in, so its row is there with no keyboard (a block
    // selected whole asks for none), and the editor focused again: on a
    // phone the "+" sheet took focus. Not if something else took it while
    // the file uploaded (another field): then nothing scrolls or moves
    // focus.
    const free = focusFree(target.view.dom);
    const before = state.selection;
    const still = before.eq(job.batch.since);
    const select = still && isLast(job);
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
    if (still) {
      // Where this block left it, for the next of theirs to find.
      job.batch.since = target.state.selection;
    }
    const name = job.file.name;
    if (cardPlace(target.state, job.id)) {
      // Refused (the schema the editor may write is older now): nothing went in.
      target.view.dispatch(removeCard(target.state.tr, job.id));
      tell(job, t('rich-editor.upload-not-put-in', "{{ name }} couldn't be put in here.", { name }));
    } else {
      if (select && free) {
        target.commands.focus();
      }
      tell(job, t('rich-editor.upload-done', '{{ name }} is in.', { name }));
    }
    job.card.destroy();
  };

  /**
   * Says what became of a card's file under the editor (its notice is a
   * status, which a screen reader reads out), naming it: in, failed, or put
   * in nowhere. After the refusals of the files that came with it, which
   * the person has yet to act on; a card says nothing out loud itself.
   */
  const tell = (job: Job, news: string) => notify([...job.batch.said, news].join(' '));

  // Its card goes, and the notice names it with the others refused.
  const refuse = (job: Job, why: string) => {
    job.state = 'gone';
    takeAway(job);
    job.batch.said.push(why);
    notify(job.batch.said.join(' '));
  };

  /**
   * The file made ready (`made`), in its turn (`inTurn`): a picture made
   * smaller, and without where it was taken, a movie without where it was
   * filmed, the card saying "Preparing…" meanwhile, waiting included. A
   * file sent as a file only if its bytes say it is one of them (typeOf),
   * and then only cleaned: anything else goes as it is, and is never said
   * to be prepared. Either way it is measured
   * then, as it will go: a 12 MB photo that becomes 1.5 MB goes in under a
   * 2 MB limit, and a GIF named as a JPEG, which its name took past the
   * check made at once (refusedSizeNow: a photo may come out smaller), is
   * held to the limit as it is. Null if it may not go after all (its card
   * goes, and the notice names it with the others refused), or if it was
   * called off meanwhile.
   */
  const prepare = async (job: Job): Promise<File | null> => {
    const type = await typeOf(job.file, job.media);
    if (job.state !== 'live') {
      return null;
    }
    let ready: File | null = job.file;
    if (prepares() && readies(job.file, type)) {
      job.card.setPhase('preparing');
      ready = await inTurn(
        () => job.state === 'live',
        () => made(job.file, job.media, type),
      );
    }
    if (job.state !== 'live') {
      return null;
    }
    if (ready === null) {
      refuse(job, refusedLocation(job.file.name));

      return null;
    }
    const tooLarge = refusedSize(ready, job.file.name);
    if (tooLarge) {
      refuse(job, tooLarge);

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
    job.counted.setFailed(false);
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
        job.counted.setFailed(true);
        job.card.setPhase('failed');
        tell(job, t('rich-editor.upload-failed', 'Could not upload {{ name }}. Try again.', { name: job.file.name }));
      }
    } finally {
      live.delete(controller);
      if (job.controller === controller) {
        job.controller = null;
      }
    }
  };

  const send = async (picked: File, kind: MediaKind): Promise<SentFile> => {
    const file = withFileType(picked);
    const upload = latest.current.host.upload;
    if (!upload) {
      // Nothing to send it to: the editor takes no files (EditorHost.upload).
      return null;
    }
    const prepared = prepares();
    const refused = refusedType(file, kind) ?? refusedSizeNow(file, kind);
    if (refused) {
      return { error: refused };
    }
    notify(t('rich-editor.uploading', 'Uploading {{ name }}…', { name: file.name }));
    // On the list from the start, so that taking the editor out while the
    // picture is made smaller calls its upload off before it begins.
    const controller = new AbortController();
    live.add(controller);
    const progress = progressNotice(file.name, latest);
    try {
      // A picture made ready first, in its turn, and measured then, as it
      // will go; a file sent as a file only if its bytes say it is one.
      const type = prepared ? await typeOf(file, kind) : '';
      const ready =
        prepared && readies(file, type)
          ? await inTurn(
              () => !controller.signal.aborted,
              () => made(file, kind, type),
            )
          : file;
      if (controller.signal.aborted) {
        return null;
      }
      if (ready === null) {
        return { error: refusedLocation(file.name) };
      }
      const tooLarge = prepared ? refusedSize(ready, file.name) : null;
      if (tooLarge) {
        return { error: tooLarge };
      }
      const src = await upload(ready, { kind, signal: controller.signal, onProgress: progress.report });

      return controller.signal.aborted
        ? null
        : { src, done: t('rich-editor.upload-done', '{{ name }} is in.', { name: file.name }), file: ready };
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
   * Each picture uploaded in turn, then put in after the one before it (the
   * first after the slide the picker was opened on), selected, in one
   * transaction, moved by every change since the picker opened (a
   * collaborator's rewrite of the carousel too), and only while the editor
   * takes edits. If the carousel went meanwhile, the pictures go in on their
   * own where it was, still in their order. What did not go in, and how
   * many went in on their own, is said once they are all done.
   */
  const slides = async (picked: readonly File[], target: SlideTarget, counted: readonly CountedFile[]) => {
    const files = picked.map(withFileType);
    const said: string[] = [];
    let next = { carouselPos: target.carouselPos, index: target.index, anchor: target.anchor };
    // Once the carousel went: just after the last picture put in on its
    // own, followed from then on, so the next one goes after it.
    let alone: { pos: number; changes: TrackedChanges } | null = null;
    // How many went in on their own.
    let apart = 0;
    try {
      for (const [index, file] of files.entries()) {
        const sent = await send(file, 'image');
        // Its upload is over: it goes in now, or not at all.
        counted[index].done();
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
        notify(sent.done);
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
    // What did not go in, if anything; else the last picture's news stays.
    if (said.length > 0) {
      notify(said.join(' '));
    }
  };

  const insert = (
    picked: readonly File[],
    at: UploadTarget,
    held: number,
    since: Selection,
    counted: readonly CountedFile[],
  ) => {
    const target = editorNow();
    const place = target ? cardPlace(target.state, held) : null;
    if (!target || !place || !target.isEditable) {
      // None of them shows as a card: none is on its way any more.
      for (const one of counted) {
        one.done();
      }
      // The editor takes no edits now: the place goes, and a notice says why.
      if (target && place) {
        target.view.dispatch(removeCard(target.state.tr, held));
        notify(t('rich-editor.not-editable-now', "This can't be edited right now."));
      }

      return;
    }
    const said: string[] = [];
    const going = picked.map(withFileType).flatMap((file, index) => {
      const media = at.media ?? kindOf(file);
      // A file that may be made ready first is measured once prepare had
      // it, made ready or not; at once too, unless it may come out smaller,
      // and then only against the ceiling (refusedSizeNow).
      const prepared = prepares();
      const refused = refusedType(file, media) ?? refusedSizeNow(file, media);
      if (refused) {
        said.push(refused);
        counted[index].done();
      }

      return refused ? [] : [{ file, media, prepared, counted: counted[index] }];
    });
    if (said.length > 0) {
      notify(said.join(' '));
    }
    const batch: Batch = { jobs: [], said, since };
    const places: UploadCardPlace[] = going.map(({ file, media, prepared, counted: one }) => {
      const job: Job = {
        id: nextId(),
        batch,
        file,
        ready: prepared ? null : file,
        media,
        controller: null,
        state: 'live',
        counted: one,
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

      return {
        ...place,
        id: job.id,
        dom: job.card.dom,
        type: at.into === 'carousel' && media === 'image' ? 'carousel' : media,
      };
    });
    // Their cards take the place held for them; none at all, and it goes.
    target.view.dispatch(
      places.length > 0 ? addCards(target.state.tr, places, held, drawCards) : removeCard(target.state.tr, held),
    );
    for (const job of batch.jobs) {
      void start(job);
    }
  };

  const destroy = () => {
    for (const job of jobs.values()) {
      job.state = 'gone';
      job.card.destroy();
    }
    jobs.clear();
  };

  return { insert, send, slides, destroy };
}
