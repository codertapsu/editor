import { Extension } from '@tiptap/core';

import { paletteToken, type PaletteToken } from './palette.js';

/** A divider's line (schema 2); solid is the default and is not stored. */
export const DIVIDER_VARIANTS = ['dashed', 'dotted', 'gradient'] as const;
export type DividerVariant = (typeof DIVIDER_VARIANTS)[number];

export function dividerVariant(value: unknown): DividerVariant | null {
  return (DIVIDER_VARIANTS as readonly unknown[]).includes(value)
    ? (value as DividerVariant)
    : null;
}

/** The colour Yoopta gives a divider nobody coloured: a plain one here. */
const YOOPTA_DEFAULT_COLOR = '#efefee';

/** A divider's colour as a palette token; none for Yoopta's default grey. */
export function dividerColor(value: unknown): PaletteToken | null {
  return typeof value === 'string' && value.trim().toLowerCase() === YOOPTA_DEFAULT_COLOR
    ? null
    : paletteToken(value);
}

/**
 * How a divider is drawn, as Yoopta's could be (schema 2): its line and its
 * colour (a palette token). Both default to null, a plain line in the
 * reader's colour; each reads from HTML through its own rule, which also
 * reads the `data-meta-theme` and `data-meta-color` of Yoopta's own export.
 */
export const DividerStyle = Extension.create({
  name: 'dividerStyle',

  addGlobalAttributes() {
    return [
      {
        types: ['horizontalRule'],
        attributes: {
          variant: {
            default: null,
            parseHTML: (element) =>
              dividerVariant(
                element.getAttribute('data-variant') ?? element.getAttribute('data-meta-theme'),
              ),
            renderHTML: (attributes) => {
              const variant = dividerVariant(attributes['variant']);
              return variant ? { 'data-variant': variant } : {};
            },
          },
          color: {
            default: null,
            parseHTML: (element) =>
              dividerColor(
                element.getAttribute('data-color') ?? element.getAttribute('data-meta-color'),
              ),
            renderHTML: (attributes) => {
              const token = paletteToken(attributes['color']);
              return token ? { 'data-color': token } : {};
            },
          },
        },
      },
    ];
  },
});
