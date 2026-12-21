/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// A closed chip, one the reader may not see, and a day overdue are drawn in
// colours of their own, at the text's size: with the stylesheet's fallbacks
// (no theme), each must read at 4.5:1 or more on its tint over a white page.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];

/** The declarations of the first rule whose selector list holds `selector` exactly, by property. */
function declarations(stylesheet: string, selector: string): Map<string, string> {
  const rule = [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, selectors]) =>
    (selectors ?? '')
      .split(',')
      .map((part) => part.trim())
      .includes(selector),
  );
  if (!rule) {
    throw new Error(`no rule for ${selector}`);
  }

  return new Map(
    (rule[2] ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((declaration) => {
        const colon = declaration.indexOf(':');

        return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()] as const;
      }),
  );
}

/** A custom property's fallback: what `var(--name, fallback)` draws without a theme. */
const fallback = (value = '') => /^var\(--[\w-]+,\s*(.+)\)$/u.exec(value)?.[1] ?? value;

/** A colour as red, green, blue (0 to 255) and alpha: #rrggbb or rgba(). */
function rgba(color: string): [number, number, number, number] {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(color);
  if (hex) {
    return [parseInt(hex[1] ?? '', 16), parseInt(hex[2] ?? '', 16), parseInt(hex[3] ?? '', 16), 1];
  }
  const parts = /^rgba\(([^)]+)\)$/u.exec(color)?.[1]?.split(',').map(Number);
  if (parts?.length !== 4 || parts.some(Number.isNaN)) {
    throw new Error(`not a colour: ${color}`);
  }

  return parts as [number, number, number, number];
}

/** WCAG 2's relative luminance of an opaque colour. */
function luminance([red, green, blue]: readonly number[]): number {
  const [r, g, b] = [red, green, blue].map((channel = 0) => {
    const value = channel / 255;

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** The text's contrast on its background laid over a white page. */
function contrastOnWhite(text: string, background: string): number {
  const [red, green, blue, alpha] = rgba(background);
  const behind = [red, green, blue].map((channel) => channel * alpha + 255 * (1 - alpha));
  const [lighter, darker] = [luminance(rgba(text)), luminance(behind)].sort((a, b) => b - a);

  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

describe('chips drawn in colours of their own', () => {
  const editor = compile(join(__dirname, '../scss/editor.scss'), { loadPaths: LOAD_PATHS, style: 'expanded' }).css;

  it.each(['.zre__doc .zre-chip--closed', '.zre__doc .zre-chip--denied', '.zre__doc .zre-chip--overdue'])(
    '%s reads at 4.5:1 or more on its tint',
    (selector) => {
      const rule = declarations(editor, selector);

      expect(contrastOnWhite(fallback(rule.get('color')), fallback(rule.get('background')))).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );
});
