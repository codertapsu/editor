import { Node, mergeAttributes } from '@tiptap/core';

import { shortString } from '../safety.js';

/**
 * Blocks added in schema 2, for what Yoopta's notes had and schema 1 could
 * only flatten. Each one's HTML is written so that a reader on schema 1,
 * which does not know it, still reads its content in order: unknown wrappers
 * are skipped by ProseMirror's parser, their children kept.
 */

export const CAROUSEL_ASPECTS = ['1:1', '4:3', '16:9', 'auto'] as const;
export type CarouselAspect = (typeof CAROUSEL_ASPECTS)[number];

/** A carousel's slide shape; square, like Yoopta's cards, by default. */
export function carouselAspect(value: unknown): CarouselAspect {
  return (CAROUSEL_ASPECTS as readonly unknown[]).includes(value)
    ? (value as CarouselAspect)
    : '1:1';
}

/**
 * Slides swiped through one at a time: Yoopta's Carousel, the "image slider".
 * Each child is a slide, an image or a line of text, as a Yoopta slide held
 * one or the other.
 */
export const Carousel = Node.create({
  name: 'carousel',
  group: 'block',
  content: '(image | paragraph)+',
  isolating: true,
  defining: true,

  addAttributes() {
    return {
      aspect: {
        default: '1:1',
        parseHTML: (element) => carouselAspect(element.getAttribute('data-aspect')),
        renderHTML: (attributes) => ({ 'data-aspect': carouselAspect(attributes['aspect']) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="carousel"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'carousel' }, HTMLAttributes), 0];
  },
});

/**
 * Panels behind a row of titles, one shown at a time: Yoopta's Tabs. A code
 * group is tabs whose every panel is a single code block. Which tab is shown
 * is not stored: it is the reader's (Yoopta's activeTabId was UI state too).
 */
export const Tabs = Node.create({
  name: 'tabs',
  group: 'block',
  content: 'tab+',
  isolating: true,
  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-type="tabs"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'tabs' }, HTMLAttributes), 0];
  },
});

/** One tab: its title, then its panel. */
export const Tab = Node.create({
  name: 'tab',
  content: 'tabTitle block+',
  isolating: true,
  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-type="tab"]' }];
  },

  renderHTML() {
    return ['div', { 'data-type': 'tab' }, 0];
  },
});

/**
 * A tab's title, plain text: it labels the tab, and is edited as the first
 * line of its tab. A paragraph to a schema-1 reader. Isolating: Backspace at
 * the start of the panel, or Delete at the end of the title, never merges a
 * line of the panel into it (and its marks and mentions out of it).
 */
export const TabTitle = Node.create({
  name: 'tabTitle',
  content: 'text*',
  marks: '',
  defining: true,
  isolating: true,

  parseHTML() {
    // Before the paragraph's `p`.
    return [{ tag: 'p[data-type="tab-title"]', priority: 60 }];
  },

  renderHTML() {
    return ['p', { 'data-type': 'tab-title' }, 0];
  },
});

/**
 * Numbered steps, each a title over a body: Yoopta's Steps. Its numbers come
 * from the order. To a schema-1 reader it is an ordered list.
 */
export const Steps = Node.create({
  name: 'steps',
  group: 'block',
  content: 'step+',
  isolating: true,
  defining: true,

  parseHTML() {
    // Before the ordered list's `ol`.
    return [{ tag: 'ol[data-type="steps"]', priority: 60 }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['ol', mergeAttributes({ 'data-type': 'steps' }, HTMLAttributes), 0];
  },
});

/** One step: its title, then its body. */
export const Step = Node.create({
  name: 'step',
  content: 'stepTitle block+',
  isolating: true,
  defining: true,

  parseHTML() {
    // Before the list items' `li`.
    return [{ tag: 'li[data-type="step"]', priority: 60 }];
  },

  renderHTML() {
    return ['li', { 'data-type': 'step' }, 0];
  },
});

/** A step's title: a line of text, marks and mentions allowed. Isolating, as a tab's title is. */
export const StepTitle = Node.create({
  name: 'stepTitle',
  content: 'inline*',
  defining: true,
  isolating: true,

  parseHTML() {
    return [{ tag: 'p[data-type="step-title"]', priority: 60 }];
  },

  renderHTML() {
    return ['p', { 'data-type': 'step-title' }, 0];
  },
});

/** How deep a table of contents goes: headings 1 to 3, all three by default. */
export function tocDepth(value: unknown): 1 | 2 | 3 {
  const depth = Number(value);
  return depth === 1 || depth === 2 ? depth : 3;
}

/** `true` from a boolean flag in HTML or JSON, else null: the attribute's default. */
function flag(value: unknown): true | null {
  return value === true || value === '' || value === 'true' ? true : null;
}

/**
 * A table of contents: Yoopta's TableOfContents. Its entries are never
 * stored: a reader lists the document's headings, down to `depth`, when it
 * draws it. With no title, the reader shows its own ("Contents", "Mục lục").
 * Stored as an empty div (the HTML-string renderer would write an empty nav
 * as `<nav/>`, which HTML reads as an opening tag), nothing to a schema-1
 * reader. Yoopta's own export, a nav, reads too.
 */
export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      depth: {
        default: 3,
        parseHTML: (element) => tocDepth(element.getAttribute('data-depth')),
        renderHTML: (attributes) => ({ 'data-depth': String(tocDepth(attributes['depth'])) }),
      },
      title: {
        default: null,
        parseHTML: (element) => shortString(element.getAttribute('data-title'), 120),
        renderHTML: (attributes) => {
          const title = shortString(attributes['title'], 120);
          return title ? { 'data-title': title } : {};
        },
      },
      numbered: {
        default: null,
        parseHTML: (element) =>
          flag(element.getAttribute('data-numbered') ?? element.getAttribute('data-show-numbers')),
        renderHTML: (attributes) =>
          flag(attributes['numbered']) ? { 'data-numbered': 'true' } : {},
      },
      collapsible: {
        default: null,
        parseHTML: (element) => flag(element.getAttribute('data-collapsible')),
        renderHTML: (attributes) =>
          flag(attributes['collapsible']) ? { 'data-collapsible': 'true' } : {},
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'div[data-type="table-of-contents"]' },
      { tag: 'nav[data-type="table-of-contents"]' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'table-of-contents' }, HTMLAttributes)];
  },
});
