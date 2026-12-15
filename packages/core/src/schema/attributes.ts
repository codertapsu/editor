import { Extension } from '@tiptap/core';

/** Deepest indent a paragraph or heading may carry (Yoopta's `meta.depth`). */
export const MAX_INDENT = 8;

export function clampIndent(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    return 0;
  }

  return Math.min(Math.floor(number), MAX_INDENT);
}

/**
 * `indent` on paragraphs and headings. Rendered as `data-indent` rather than an
 * inline margin so the host styles it and a strict sanitizer can drop styles.
 */
export const Indent = Extension.create({
  name: 'indent',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => clampIndent(element.getAttribute('data-indent')),
            renderHTML: (attributes) =>
              attributes['indent'] > 0 ? { 'data-indent': String(attributes['indent']) } : {},
          },
        },
      },
    ];
  },
});
