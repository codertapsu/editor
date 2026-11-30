import { Node, mergeAttributes } from '@tiptap/core';

import { positiveInt, safeHref, safeMediaSrc, shortString } from '../safety.js';
import { embedSrc } from './embeds.js';

type DomAttributes = Record<string, string>;

/** DOM attributes without the empty ones, so nothing renders as `="null"`. */
function domAttributes(values: Record<string, unknown>): DomAttributes {
  const result: DomAttributes = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined && value !== '') result[key] = String(value);
  }
  return result;
}

/** For attributes a node renders itself: keep them out of the default mapping. */
const renderedByNode = { renderHTML: () => ({}) };

export const CALLOUT_VARIANTS = ['default', 'info', 'success', 'warning', 'error'] as const;
export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number];

export function calloutVariant(value: unknown): CalloutVariant {
  return (CALLOUT_VARIANTS as readonly unknown[]).includes(value)
    ? (value as CalloutVariant)
    : 'default';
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
        renderHTML: (attributes) =>
          attributes['emoji'] ? { 'data-emoji': attributes['emoji'] } : {},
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
    };
  },

  parseHTML() {
    return [
      {
        tag: 'img[src]',
        getAttrs: (element) => {
          const src = safeMediaSrc(element.getAttribute('src'));
          if (!src) return false;
          return {
            src,
            alt: shortString(element.getAttribute('alt')),
            title: shortString(element.getAttribute('title')),
            width: positiveInt(element.getAttribute('width')),
            height: positiveInt(element.getAttribute('height')),
            fit: element.getAttribute('data-fit'),
          };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const { src, alt, title, width, height, fit } = node.attrs;
    return [
      'img',
      domAttributes({
        src: safeMediaSrc(src),
        alt: alt ?? '',
        title,
        width: positiveInt(width),
        height: positiveInt(height),
        'data-fit': (IMAGE_FITS as readonly unknown[]).includes(fit) ? fit : null,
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
    };
  },

  parseHTML() {
    return [
      {
        tag: 'video[src]',
        getAttrs: (element) => {
          const src = safeMediaSrc(element.getAttribute('src'));
          if (!src) return false;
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
    const { src, poster, width, height } = node.attrs;
    return [
      'video',
      domAttributes({
        src: safeMediaSrc(src),
        poster: safeMediaSrc(poster),
        width: positiveInt(width),
        height: positiveInt(height),
        controls: 'true',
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
          if (!src) return false;
          return {
            src,
            name:
              shortString(element.getAttribute('data-name')) ?? shortString(element.textContent),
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
 * An external player (YouTube, Vimeo…), stored as provider + id. The frame
 * source comes from the allowlist in `embeds.ts` at render time; a provider
 * outside it degrades to a plain link.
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
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="embed"]',
        getAttrs: (element) => ({
          provider: shortString(element.getAttribute('data-provider'), 32),
          providerId: shortString(element.getAttribute('data-provider-id'), 64),
          url: safeHref(element.getAttribute('data-url')),
        }),
      },
    ];
  },

  renderHTML({ node }) {
    const { provider, providerId, url, width, height } = node.attrs;
    const href = safeHref(url);
    const wrapper = domAttributes({
      'data-type': 'embed',
      'data-provider': shortString(provider, 32),
      'data-provider-id': shortString(providerId, 64),
      'data-url': href,
    });
    const src = embedSrc(provider, providerId);

    if (src) {
      return [
        'div',
        wrapper,
        [
          'iframe',
          domAttributes({
            src,
            width: positiveInt(width),
            height: positiveInt(height),
            title: `${provider} player`,
            loading: 'lazy',
            allowfullscreen: 'true',
            allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
            // An iframe inherits the page's referrer policy; zira's gateway
            // sends no-referrer, which YouTube rejects (error 153).
            referrerpolicy: 'strict-origin-when-cross-origin',
            sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups',
          }),
        ],
      ];
    }

    return href
      ? [
          'div',
          wrapper,
          ['a', { href, target: '_blank', rel: 'noopener noreferrer nofollow' }, href],
        ]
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
      `@${name}`,
    ];
  },

  renderText({ node }) {
    return `@${shortString(node.attrs['label']) ?? ''}`;
  },
});
