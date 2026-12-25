/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// A closed chip, one the reader may not see, and a day overdue are drawn in
// colours of their own, at the text's size: with the stylesheet's fallbacks
// (no theme), each must read at 4.5:1 or more on its tint over a white page.
// The words somebody commented on keep the text's colour, or a quote's gray,
// over a tint that is the same on a light page and on a dark one.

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

/** A colour as red, green, blue (0 to 255) and alpha: #rrggbb, rgba() or rgb() with its alpha in percent. */
function rgba(color: string): [number, number, number, number] {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(color);
  if (hex) {
    return [parseInt(hex[1] ?? '', 16), parseInt(hex[2] ?? '', 16), parseInt(hex[3] ?? '', 16), 1];
  }
  const parts = /^rgba?\(([^)]+)\)$/u
    .exec(color)?.[1]
    ?.split(/[\s,/]+/u)
    .map((part) => (part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number(part)));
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

/** The text's contrast on its background laid over a page: a white one, unless told which. */
function contrastOn(text: string, background: string, page = '#ffffff'): number {
  const [red, green, blue, alpha] = rgba(background);
  const under = rgba(page);
  const behind = [red, green, blue].map((channel, at) => channel * alpha + (under[at] ?? 0) * (1 - alpha));
  const [lighter, darker] = [luminance(rgba(text)), luminance(behind)].sort((a, b) => b - a);

  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

const stylesheet = (file: string): string => compile(file, { loadPaths: LOAD_PATHS, style: 'expanded' }).css;

const editor = stylesheet(join(__dirname, '../scss/editor.scss'));

describe('chips drawn in colours of their own', () => {
  it.each(['.zre__doc .zre-chip--closed', '.zre__doc .zre-chip--denied', '.zre__doc .zre-chip--overdue'])(
    '%s reads at 4.5:1 or more on its tint',
    (selector) => {
      const rule = declarations(editor, selector);

      expect(contrastOn(fallback(rule.get('color')), fallback(rule.get('background')))).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe('the words somebody commented on', () => {
  const READ_VIEW = join(__dirname, '../node_modules/@codertapsu/editor-render/scss/content.scss');
  /** Light and dark: what is behind the text, the text, and the gray of a quote or of a to-do that is done. */
  const PAGES = [
    { page: 'a light page', surface: '#ffffff', text: '#1f2328', gray: '#4b5565' },
    { page: 'a dark page', surface: '#0d1117', text: '#e6edf3', gray: '#9198a1' },
    { page: 'a dark gray page', surface: '#1f252d', text: '#f3f5f8', gray: '#aab4c2' },
  ];
  const MARKS = [
    { where: 'the editor', css: editor, marked: '.zre-comment' },
    { where: 'the read view', css: stylesheet(READ_VIEW), marked: '.zdoc-view .zdoc-comment' },
  ];

  it.each(PAGES.flatMap((page) => MARKS.map((marks) => ({ ...page, ...marks }))))(
    'are easy to read on $page in $where, and their line is seen',
    ({ surface, text, gray, css, marked }) => {
      for (const selector of [marked, `${marked}--current`]) {
        const rule = declarations(css, selector);
        const behind = fallback(rule.get('background'));

        expect(contrastOn(text, behind, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastOn(gray, behind, surface)).toBeGreaterThanOrEqual(4.5);
        const line = /#[0-9a-f]{6}/u.exec(rule.get('box-shadow') ?? '')?.[0] ?? '';
        expect(contrastOn(line, behind, surface)).toBeGreaterThanOrEqual(3);
      }
      // The ones being read about differ by more than what is behind them.
      expect(declarations(css, `${marked}--current`).get('box-shadow')).not.toBe(
        declarations(css, marked).get('box-shadow'),
      );
    },
  );
});
