import { Extension } from '@tiptap/core';

import { paletteToken } from './palette.js';

/** A cell's vertical alignment (schema 2); top is the default and is not stored. */
export const CELL_VERTICAL_ALIGNS = ['middle', 'bottom'] as const;
export type CellVerticalAlign = (typeof CELL_VERTICAL_ALIGNS)[number];

export function cellVerticalAlign(value: unknown): CellVerticalAlign | null {
  return (CELL_VERTICAL_ALIGNS as readonly unknown[]).includes(value)
    ? (value as CellVerticalAlign)
    : null;
}

const flag = (on: boolean): true | null => (on ? true : null);

/** A table option (borderless, compact) as drawn: true when on, null when off, the default. */
export function tableOption(value: unknown): true | null {
  return value === true ? true : null;
}

/**
 * How a table and its cells look, as Yoopta's tables could (schema 2): a
 * table without borders, a compact one; a cell's background and text colour
 * (palette tokens) and its vertical alignment. Each defaults to null, how
 * schema 1 drew it. Each reads from HTML through its own rule, never an
 * HTML attribute of the same name (`background` on a legacy cell is an
 * image URL).
 */
export const TablePresentation = Extension.create({
  name: 'tablePresentation',

  addGlobalAttributes() {
    return [
      {
        types: ['table'],
        attributes: {
          borderless: {
            default: null,
            parseHTML: (element) => flag(element.hasAttribute('data-borderless')),
            renderHTML: (attributes) =>
              tableOption(attributes['borderless']) ? { 'data-borderless': 'true' } : {},
          },
          compact: {
            default: null,
            parseHTML: (element) => flag(element.hasAttribute('data-compact')),
            renderHTML: (attributes) =>
              tableOption(attributes['compact']) ? { 'data-compact': 'true' } : {},
          },
        },
      },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          background: {
            default: null,
            parseHTML: (element) => paletteToken(element.getAttribute('data-background')),
            renderHTML: (attributes) => {
              const token = paletteToken(attributes['background']);
              return token ? { 'data-background': token } : {};
            },
          },
          color: {
            default: null,
            parseHTML: (element) => paletteToken(element.getAttribute('data-color')),
            renderHTML: (attributes) => {
              const token = paletteToken(attributes['color']);
              return token ? { 'data-color': token } : {};
            },
          },
          verticalAlign: {
            default: null,
            parseHTML: (element) => cellVerticalAlign(element.getAttribute('data-valign')),
            renderHTML: (attributes) => {
              const align = cellVerticalAlign(attributes['verticalAlign']);
              return align ? { 'data-valign': align } : {};
            },
          },
        },
      },
    ];
  },
});
