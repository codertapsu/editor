import { Node, mergeAttributes } from '@tiptap/core';

import { chipAsText } from '../render/chip-text.js';
import { positiveInt, safeHref, safeMediaSrc, shortString } from '../safety.js';
import { EMBED_ID_MAX, embedFrame, embedFramePolicy, embedSrc } from './embeds.js';

type DomAttributes = Record<string, string>;

/** DOM attributes without the empty ones, so nothing renders as `="null"`. */
function domAttributes(values: Record<string, unknown>): DomAttributes {
  const result: DomAttributes = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined && value !== '') {
      result[key] = String(value);
    }
  }
  return result;
}

/** For attributes a node renders itself: keep them out of the default mapping. */
const renderedByNode = { renderHTML: () => ({}) };

export const CALLOUT_VARIANTS = ['default', 'info', 'success', 'warning', 'error'] as const;
export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number];

export function calloutVariant(value: unknown): CalloutVariant {
  return (CALLOUT_VARIANTS as readonly unknown[]).includes(value) ? (value as CalloutVariant) : 'default';
}

/** A highlighted box of blocks (Yoopta's Callout). */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      variant: {
        default: 'default',
        parseHTML: (element) => calloutVariant(element.getAttribute('data-variant')),
        renderHTML: (attributes) => ({ 'data-variant': attributes['variant'] }),
      },
      emoji: {
        default: null,
        parseHTML: (element) => shortString(element.getAttribute('data-emoji'), 16),
        renderHTML: (attributes) => (attributes['emoji'] ? { 'data-emoji': attributes['emoji'] } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'callout' }, HTMLAttributes), 0];
  },
});

export const IMAGE_FITS = ['contain', 'cover', 'fill'] as const;

/**
 * Where a picture, video or player sits across the page (schema 2). Left is
 * the default and is never stored: an image aligned left stays schema 1.
 */
export const MEDIA_ALIGNS = ['center', 'right'] as const;
export type MediaAlign = (typeof MEDIA_ALIGNS)[number];

export function mediaAlign(value: unknown): MediaAlign | null {
  return (MEDIA_ALIGNS as readonly unknown[]).includes(value) ? (value as MediaAlign) : null;
}

/** An image's corner radius in pixels, 1 to 50 (schema 2); square corners are null. */
export function imageRadius(value: unknown): number | null {
  const radius = positiveInt(value);
  return radius ? Math.min(radius, 50) : null;
}

/** `true` for a video's boolean setting in HTML or JSON; null otherwise, the attribute's default. */
export function mediaFlag(value: unknown): true | null {
  return value === true || value === '' || value === 'true' ? true : null;
}

/** How a picture or video fills its box; null for the default. */
export function mediaFit(value: unknown): (typeof IMAGE_FITS)[number] | null {
  return (IMAGE_FITS as readonly unknown[]).includes(value) ? (value as (typeof IMAGE_FITS)[number]) : null;
}

/** `false` when a video's controls are hidden; null when shown, the default. */
export function videoControls(value: unknown): false | null {
  return value === false ? false : null;
}

/**
 * A schema-2 attribute a node renders itself, read from HTML by its own
 * rule. Without one, Tiptap reads the HTML attribute of the same name and
 * lets it override the node's parse rule: `<video controls="true">` would
 * come back with controls set, needing schema 2 for nothing, and a legacy
 * `<img align>` would skip the alignment check.
 */
const newer = (parseHTML: (element: HTMLElement) => unknown) => ({
  default: null,
  renderHTML: () => ({}),
  parseHTML,
});
const alignAttr = newer((element) => mediaAlign(element.getAttribute('data-align')));

export const ImageNode = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null, ...renderedByNode },
      alt: { default: null, ...renderedByNode },
      title: { default: null, ...renderedByNode },
      width: { default: null, ...renderedByNode },
      height: { default: null, ...renderedByNode },
      fit: { default: null, ...renderedByNode },
      // Schema 2.
      align: alignAttr,
      radius: newer((element) => imageRadius(element.getAttribute('data-radius'))),
    };
  },

  parseHTML() {
    return [
      {
        tag: 'img[src]',
        getAttrs: (element) => {
          const src = safeMediaSrc(element.getAttribute('src'));
          if (!src) {
            return false;
          }
          return {
            src,
            alt: shortString(element.getAttribute('alt')),
            title: shortString(element.getAttribute('title')),
            width: positiveInt(element.getAttribute('width')),
            height: positiveInt(element.getAttribute('height')),
            fit: mediaFit(element.getAttribute('data-fit')),
          };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const { src, alt, title, width, height, fit, align, radius } = node.attrs;
    return [
      'img',
      domAttributes({
        src: safeMediaSrc(src),
        alt: alt ?? '',
        title,
        width: positiveInt(width),
        height: positiveInt(height),
        'data-fit': mediaFit(fit),
        'data-align': mediaAlign(align),
        'data-radius': imageRadius(radius),
        loading: 'lazy',
        decoding: 'async',
      }),
    ];
  },
});

/** An uploaded video file. Provider videos (YouTube…) are `embed` nodes. */
export const VideoNode = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null, ...renderedByNode },
      poster: { default: null, ...renderedByNode },
      width: { default: null, ...renderedByNode },
      height: { default: null, ...renderedByNode },
      // Schema 2. Each default (null) is how schema 1 played a video:
      // controls shown, no loop, sound on, no autoplay.
      align: alignAttr,
      fit: newer((element) => mediaFit(element.getAttribute('data-fit'))),
      // Only the dialect's own marker: any pasted <video> without `controls`
      // would otherwise turn them off.
      controls: newer((element) => (element.getAttribute('data-controls') === 'false' ? false : null)),
      loop: newer((element) => (element.hasAttribute('loop') ? true : null)),
      muted: newer((element) => (element.hasAttribute('muted') ? true : null)),
      autoplay: newer((element) => (element.hasAttribute('autoplay') ? true : null)),
    };
  },

  parseHTML() {
    return [
      {
        tag: 'video[src]',
        getAttrs: (element) => {
          const src = safeMediaSrc(element.getAttribute('src'));
          if (!src) {
            return false;
          }
          return {
            src,
            poster: safeMediaSrc(element.getAttribute('poster')),
            width: positiveInt(element.getAttribute('width')),
            height: positiveInt(element.getAttribute('height')),
          };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const { src, poster, width, height, align, fit, controls, loop, muted, autoplay } = node.attrs;
    const hidden = videoControls(controls) === false;
    return [
      'video',
      domAttributes({
        src: safeMediaSrc(src),
        poster: safeMediaSrc(poster),
        width: positiveInt(width),
        height: positiveInt(height),
        'data-align': mediaAlign(align),
        'data-fit': mediaFit(fit),
        controls: hidden ? null : 'true',
        'data-controls': hidden ? 'false' : null,
        loop: mediaFlag(loop) ? 'true' : null,
        // Autoplay plays muted (browsers refuse it otherwise).
        muted: mediaFlag(muted) || mediaFlag(autoplay) ? 'true' : null,
        autoplay: mediaFlag(autoplay) ? 'true' : null,
        preload: 'metadata',
        playsinline: 'true',
      }),
    ];
  },
});

/** A file attachment, rendered as a download link. */
export const FileNode = Node.create({
  name: 'file',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null, ...renderedByNode },
      name: { default: null, ...renderedByNode },
      size: { default: null, ...renderedByNode },
      format: { default: null, ...renderedByNode },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'a[data-type="file"]',
        // Before the link mark's `a[href]`, which would otherwise claim it.
        priority: 60,
        getAttrs: (element) => {
          const src = safeMediaSrc(element.getAttribute('href'));
          if (!src) {
            return false;
          }
          return {
            src,
            name: shortString(element.getAttribute('data-name')) ?? shortString(element.textContent),
            size: positiveInt(element.getAttribute('data-size')),
            format: shortString(element.getAttribute('data-format'), 32),
          };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const { src, name, size, format } = node.attrs;
    const label = shortString(name) ?? 'file';
    return [
      'a',
      domAttributes({
        'data-type': 'file',
        href: safeMediaSrc(src),
        download: label,
        'data-name': label,
        'data-size': positiveInt(size),
        'data-format': shortString(format, 32),
        target: '_blank',
        rel: 'noopener noreferrer',
      }),
      label,
    ];
  },
});

/**
 * An external player or post (YouTube, Spotify, a post on X…), stored as
 * provider + id. The frame source comes from the allowlist in `embeds.ts` at
 * render time; a provider outside it degrades to a plain link.
 */
export const EmbedNode = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      provider: { default: null, ...renderedByNode },
      providerId: { default: null, ...renderedByNode },
      url: { default: null, ...renderedByNode },
      width: { default: null, ...renderedByNode },
      height: { default: null, ...renderedByNode },
      // Schema 2.
      align: alignAttr,
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="embed"]',
        getAttrs: (element) => ({
          provider: shortString(element.getAttribute('data-provider'), 32),
          providerId: shortString(element.getAttribute('data-provider-id'), EMBED_ID_MAX),
          url: safeHref(element.getAttribute('data-url')),
        }),
      },
    ];
  },

  renderHTML({ node }) {
    const { provider, providerId, url, width, height, align } = node.attrs;
    const href = safeHref(url);
    const wrapper = domAttributes({
      'data-type': 'embed',
      'data-provider': shortString(provider, 32),
      'data-provider-id': shortString(providerId, EMBED_ID_MAX),
      'data-url': href,
      'data-align': mediaAlign(align),
    });
    const src = embedSrc(provider, providerId);
    const frame = embedFrame(provider, providerId);

    if (src && frame) {
      return [
        'div',
        wrapper,
        [
          'iframe',
          domAttributes({
            src,
            width: positiveInt(width),
            height: positiveInt(height) ?? frame.height,
            title: frame.title,
            ...embedFramePolicy(provider),
          }),
        ],
      ];
    }

    return href
      ? ['div', wrapper, ['a', { href, target: '_blank', rel: 'noopener noreferrer nofollow' }, href]]
      : ['div', wrapper];
  },
});

/**
 * An @mention chip. The HTML keeps Yoopta's `data-mention-*` dialect, so builds
 * still running Yoopta read new comments and descriptions without losing the
 * chip, and its visible text is the name.
 */
export const Mention = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,

  addAttributes() {
    return {
      id: { default: null, ...renderedByNode },
      label: { default: null, ...renderedByNode },
      kind: { default: 'user', ...renderedByNode },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-mention-id]',
        getAttrs: (element) => ({
          id: shortString(element.getAttribute('data-mention-id'), 128),
          label:
            shortString(element.getAttribute('data-mention-name')) ??
            shortString(element.textContent?.replace(/^@/, '')),
          kind: shortString(element.getAttribute('data-mention-type'), 32) ?? 'user',
        }),
      },
    ];
  },

  renderHTML({ node }) {
    const { id, label, kind } = node.attrs;
    const name = shortString(label) ?? '';
    return [
      'span',
      domAttributes({
        'data-type': 'mention',
        'data-mention': 'true',
        'data-mention-id': shortString(id, 128),
        'data-mention-name': name,
        'data-mention-type': shortString(kind, 32) ?? 'user',
        class: 'mention',
      }),
      // Stored, and what an older reader shows: `@name` for every kind, as always.
      `@${name}`,
    ];
  },

  // A plain-text copy, and an editor's getText(), say a chip as docToText does.
  renderText({ node }) {
    return chipAsText(node.attrs);
  },
});
