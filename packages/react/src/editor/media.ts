import { imageRadius, mediaAlign, safeMediaSrc } from '@codertapsu/editor-core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Command, type EditorState, NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import type { EmbedState } from '../models/embed-state.model.js';
import type { MediaKind } from '../models/media-kind.model.js';
import type { MediaSize } from '../models/media-size.model.js';
import type { MediaState } from '../models/media-state.model.js';

/**
 * The widths S, M and L store, in pixels. Full stores none: the picture at
 * its own size, at most the column's. Both views cap a width at the column.
 */
export const MEDIA_WIDTHS: Readonly<Record<'small' | 'medium' | 'large', number>> = {
  small: 200,
  medium: 320,
  large: 480,
};

/** The narrowest a picture or a video is resized to by hand. */
export const MIN_MEDIA_WIDTH = 100;

/** Alt text is capped here: a description of the picture, not an essay. */
export const MAX_ALT_LENGTH = 250;

/** The corners the row offers a picture (schema 2), in pixels: null is square. */
export const RADIUS_PRESETS: readonly (number | null)[] = [null, 8, 16, 24];

const KINDS: ReadonlySet<string> = new Set<MediaKind>(['image', 'video', 'file']);

const positive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

/** The media block the selection holds (tapped or clicked: a node selection), and where it starts. */
export function selectedMedia(state: EditorState): { node: ProseMirrorNode; pos: number } | null {
  const { selection } = state;

  return selection instanceof NodeSelection && KINDS.has(selection.node.type.name)
    ? { node: selection.node, pos: selection.from }
    : null;
}

/** The selected media block as the dock shows it; null when the selection holds none. */
export function mediaState(state: EditorState): MediaState | null {
  const selected = selectedMedia(state);
  if (!selected) {
    return null;
  }
  const { attrs, type } = selected.node;
  const width = positive(attrs['width']);
  const preset = (Object.keys(MEDIA_WIDTHS) as (keyof typeof MEDIA_WIDTHS)[]).find(
    (size) => MEDIA_WIDTHS[size] === width,
  );
  const size: MediaSize = width === null ? 'full' : (preset ?? 'custom');

  return {
    kind: type.name as MediaKind,
    src: safeMediaSrc(attrs['src']),
    alt: typeof attrs['alt'] === 'string' ? attrs['alt'] : null,
    name: typeof attrs['name'] === 'string' ? attrs['name'] : null,
    size,
    inCarousel: state.doc.resolve(selected.pos).parent.type.name === 'carousel',
    align: type.name === 'file' ? null : mediaAlign(attrs['align']),
    radius: type.name === 'image' ? imageRadius(attrs['radius']) : null,
    // As editor-core and the read view read them: only true plays by itself,
    // mutes or loops; only false hides the controls.
    playback: {
      autoplay: attrs['autoplay'] === true,
      muted: attrs['muted'] === true,
      loop: attrs['loop'] === true,
      controls: attrs['controls'] !== false,
    },
  };
}

/** The embed the selection holds (tapped or clicked), and where it starts. */
export function selectedEmbed(state: EditorState): { node: ProseMirrorNode; pos: number } | null {
  const { selection } = state;

  return selection instanceof NodeSelection && selection.node.type.name === 'embed'
    ? { node: selection.node, pos: selection.from }
    : null;
}

/** The selected embed as the dock shows it; null when the selection holds none. */
export function embedState(state: EditorState): EmbedState | null {
  const selected = selectedEmbed(state);

  return selected ? { align: mediaAlign(selected.node.attrs['align']) } : null;
}

/**
 * Sets attributes of the selected picture, video or embed (schema 2's
 * place, corners and playback): one transaction, the block still
 * selected. The caller writes canonical values only: null for a default
 * (the start, square corners, a flag off), true for a flag on, false only
 * to hide a video's controls.
 */
export function setMediaAttrs(attrs: Readonly<Record<string, unknown>>): Command {
  return (state, dispatch) => {
    const selected = selectedMedia(state) ?? selectedEmbed(state);
    if (!selected) {
      return false;
    }
    if (dispatch) {
      const tr = state.tr.setNodeMarkup(selected.pos, undefined, { ...selected.node.attrs, ...attrs });
      dispatch(tr.setSelection(NodeSelection.create(tr.doc, selected.pos)));
    }

    return true;
  };
}

/**
 * A picture's or a video's ratio, height over width: its own, from its
 * element in the editor once loaded, else the stored size's; null when
 * neither is known yet.
 */
export function mediaRatio(view: EditorView, pos: number, node: ProseMirrorNode): number | null {
  const dom = view.nodeDOM(pos);
  // The element itself, or inside its view (MediaView).
  const media = dom instanceof Element ? (dom.matches('img, video') ? dom : dom.querySelector('img, video')) : null;
  if (media instanceof HTMLImageElement && media.naturalWidth > 0) {
    return media.naturalHeight / media.naturalWidth;
  }
  if (media instanceof HTMLVideoElement && media.videoWidth > 0) {
    return media.videoHeight / media.videoWidth;
  }
  const width = positive(node.attrs['width']);
  const height = positive(node.attrs['height']);

  return width && height ? height / width : null;
}

/** The size attributes for a width (null for Full): the height follows the ratio, when it is known. */
export function sizeAttrs(width: number | null, ratio: number | null): { width: number | null; height: number | null } {
  return width === null ? { width: null, height: null } : { width, height: ratio ? Math.round(width * ratio) : null };
}

/** The longest name a file is saved under, in characters (code points). */
const MAX_DOWNLOAD_NAME = 120;

/**
 * A name to save a file as: the stored one without what a file name may
 * not hold (path separators, control characters, reserved punctuation,
 * leading dots) or should not (bidi controls and zero-width characters: a
 * right-to-left override makes "invoice\u202Efdp.exe" read as
 * "invoiceexe.pdf"). A long name is shortened before its extension, and
 * by whole characters, never through an emoji. The fallback when nothing
 * is left.
 */
export function downloadName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const name = value
    .replace(/\p{Cf}+/gu, '')
    .replace(/[\p{Cc}<>:"/\\|?*]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim();
  if (Array.from(name).length <= MAX_DOWNLOAD_NAME) {
    return name || fallback;
  }
  // A short tail after the last dot is the extension: it stays.
  const dot = name.lastIndexOf('.');
  const tail = dot > 0 ? Array.from(name.slice(dot)) : [];
  const extension = tail.length > 1 && tail.length <= 16 ? tail.join('') : '';
  const base = Array.from(extension ? name.slice(0, dot) : name);

  return (
    base
      .slice(0, MAX_DOWNLOAD_NAME - Array.from(extension).length)
      .join('')
      .trimEnd() + extension
  );
}
