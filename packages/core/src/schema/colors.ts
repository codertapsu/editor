import { Highlight } from '@tiptap/extension-highlight';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import type { TagParseRule } from '@tiptap/pm/model';

import { PALETTE_COLORS, paletteToken } from './palette.js';

/*
 * Text colour and highlight, drawn as palette tokens: `<span data-color>`
 * and `<mark data-color>`, never an inline style. The marks stay schema 1
 * and store a CSS colour (the palette's own value, which the UI writes); a
 * reader draws the token in its theme's colour, as a class, light or dark.
 * A colour off the palette draws as its nearest token, anything that is not
 * a colour as nothing.
 */

/** A colour read from HTML (a token, or a pasted style) as its nearest token's palette value. */
function fromHtml(value: string | null | undefined, kind: 'text' | 'highlight'): string | null {
  const token = paletteToken(value);
  return token ? PALETTE_COLORS[token][kind] : null;
}

/** The token a stored colour draws as, in `data-color`; nothing for no colour. */
function toHtml(color: unknown): Record<string, string> {
  const token = paletteToken(color);
  return token ? { 'data-color': token } : {};
}

/** Tiptap's TextStyle, which also reads a span whose only attribute is its colour token. */
export const PaletteTextStyle = TextStyle.extend({
  parseHTML() {
    return ((this.parent?.() ?? []) as TagParseRule[]).map(
      (rule): TagParseRule => ({
        ...rule,
        getAttrs: (element) =>
          element.hasAttribute('data-color') ? {} : rule.getAttrs?.(element) ?? {},
      }),
    );
  },
});

/** Tiptap's Color: the text colour as a token. */
export const PaletteColor = Color.extend({
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          color: {
            default: null,
            parseHTML: (element) =>
              fromHtml(element.getAttribute('data-color') ?? element.style.color, 'text'),
            renderHTML: (attributes) => toHtml(attributes['color']),
          },
        },
      },
    ];
  },
});

/** Tiptap's Highlight, in colours: the highlight as a token. */
export const PaletteHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) =>
          fromHtml(
            element.getAttribute('data-color') ?? element.style.backgroundColor,
            'highlight',
          ),
        renderHTML: (attributes) => toHtml(attributes['color']),
      },
    };
  },
});
