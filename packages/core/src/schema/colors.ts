import { Highlight } from '@tiptap/extension-highlight';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import type { TagParseRule } from '@tiptap/pm/model';

import { PALETTE_COLORS, paletteToken } from './palette.js';

/*
 * Text colour and highlight, drawn as palette tokens, never an inline
 * style: `<span data-palette="red" data-color="#DC2626">` and the same on
 * `<mark>`. The marks stay schema 1 and store a CSS colour (the palette's
 * own value, which the UI writes); a reader draws the token in its theme's
 * colour, as a class, light or dark. `data-color` holds the token's palette
 * value: 0.2.0 reads a highlight's as a CSS colour, so it draws the light
 * value, not the keyword ("blue" would be #0000ff behind black text). A
 * colour off the palette draws as its nearest token, anything that is not a
 * colour as nothing.
 */

/** A colour read from HTML (a token, or a pasted style) as its nearest token's palette value. */
function fromHtml(value: string | null | undefined, kind: 'text' | 'highlight'): string | null {
  const token = paletteToken(value);
  return token ? PALETTE_COLORS[token][kind] : null;
}

/** The token a stored colour draws as, and its palette value; nothing for no colour. */
function toHtml(color: unknown, kind: 'text' | 'highlight'): Record<string, string> {
  const token = paletteToken(color);
  return token ? { 'data-color': PALETTE_COLORS[token][kind], 'data-palette': token } : {};
}

/** The class a page that shows a document draws a colour by (editor-render): a copy of its words has it. */
const SHOWN_AS = /(?:^|\s)zdoc-(?:color|highlight)-(\w+)/;

/** The colour an element names: its token, else its colour, else the one it is shown in, else its style. */
const named = (element: HTMLElement, style: string): string | null =>
  element.getAttribute('data-palette') ??
  element.getAttribute('data-color') ??
  SHOWN_AS.exec(element.className)?.[1] ??
  style;

/**
 * Tiptap's TextStyle, which also reads a span whose only attribute is its
 * colour token, and none that names no colour: a browser writes a style on
 * whatever it copies off a page.
 */
export const PaletteTextStyle = TextStyle.extend({
  parseHTML() {
    return ((this.parent?.() ?? []) as TagParseRule[]).map((rule): TagParseRule => ({
      ...rule,
      getAttrs: (element) => {
        if (element.hasAttribute('data-palette') || element.hasAttribute('data-color')) {
          return {};
        }
        // First, as it hands the span's style on to those within it.
        const attrs = rule.getAttrs?.(element) ?? {};

        return fromHtml(named(element, element.style.color), 'text') === null ? false : attrs;
      },
    }));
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
            parseHTML: (element) => fromHtml(named(element, element.style.color), 'text'),
            renderHTML: (attributes) => toHtml(attributes['color'], 'text'),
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
        parseHTML: (element) => fromHtml(named(element, element.style.backgroundColor), 'highlight'),
        renderHTML: (attributes) => toHtml(attributes['color'], 'highlight'),
      },
    };
  },
});
