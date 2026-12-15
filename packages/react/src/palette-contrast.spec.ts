/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'sass';

// The palette map (_palette.scss) and the overrides both views generate from
// it: a text color falling under 4.5:1 on the highlight or the table cell
// behind it is drawn in the theme's text color instead. Contrast is recomputed
// here, in TypeScript, from the map itself, so a changed color can neither
// leave a pair unreadable nor keep overriding one that reads well now.

type Base = 'light' | 'dark';

const BASES: readonly Base[] = ['light', 'dark'];
// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];
const RENDER_SCSS = join(__dirname, '../node_modules/@codertapsu/editor-render/scss');

/** The base text color each view falls back to without a theme's (_palette.scss). */
const FALLBACK: Readonly<Record<Base, string>> = { light: '#1f2328', dark: '#f7f9fc' };

/** WCAG 2's relative luminance of a #rrggbb color. */
function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2's contrast ratio of two colors, 1 to 21. */
function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Per token: its text color and its highlight, on each base. */
type Shades = Readonly<Record<Base, { text: string; highlight: string }>>;

/** _palette.scss's $colors, as written: light text, light highlight, dark text, dark highlight. */
function palette(): ReadonlyMap<string, Shades> {
  const source = readFileSync(join(RENDER_SCSS, '_palette.scss'), 'utf8');
  const map = /\$colors: \(([\s\S]*?)\n\);/.exec(source)?.[1] ?? '';
  return new Map(
    [...map.matchAll(/"([a-z]+)": (#[0-9a-f]{6}) (#[0-9a-f]{6}) (#[0-9a-f]{6}) (#[0-9a-f]{6}),/g)].map(
      ([, token, lightText, lightHighlight, darkText, darkHighlight]) => [
        token,
        { light: { text: lightText, highlight: lightHighlight }, dark: { text: darkText, highlight: darkHighlight } },
      ],
    ),
  );
}

/** The (text, highlight) pairs of a base under 4.5:1, as `text/highlight`. */
function unreadable(colors: ReadonlyMap<string, Shades>, base: Base): string[] {
  return [...colors].flatMap(([text, shades]) =>
    [...colors]
      .filter(([, behind]) => contrast(shades[base].text, behind[base].highlight) < 4.5)
      .map(([highlight]) => `${text}/${highlight}`),
  );
}

/**
 * One way a stylesheet writes an override: the selector after the base, the
 * capture holding the text token and the one holding the highlight's (or
 * none: a highlight with no color, drawn yellow).
 */
interface Form {
  name: string;
  pattern: RegExp;
  text: number;
  highlight: number | null;
}

const EDITOR_FORMS: readonly Form[] = [
  {
    name: 'colored text in a highlight',
    pattern: /^\.zre__doc mark\[data-palette=([a-z]+)\] span\[data-palette=([a-z]+)\]$/,
    text: 2,
    highlight: 1,
  },
  {
    name: 'a highlight in colored text',
    pattern: /^\.zre__doc span\[data-palette=([a-z]+)\] mark\[data-palette=([a-z]+)\]$/,
    text: 1,
    highlight: 2,
  },
  {
    name: 'colored text in a plain highlight',
    pattern: /^\.zre__doc mark:not\(\[data-palette\]\) span\[data-palette=([a-z]+)\]$/,
    text: 1,
    highlight: null,
  },
  {
    name: 'a plain highlight in colored text',
    pattern: /^\.zre__doc span\[data-palette=([a-z]+)\] mark:not\(\[data-palette\]\)$/,
    text: 1,
    highlight: null,
  },
  {
    name: "a highlight in a cell's colored text",
    pattern: /^\.zre__doc :is\(td, th\)\[data-color=([a-z]+)\] mark\[data-palette=([a-z]+)\]$/,
    text: 1,
    highlight: 2,
  },
  {
    name: "a cell's text color on its background",
    pattern: /^\.zre__doc :is\(td, th\)\[data-color=([a-z]+)\]:is\(td, th\)\[data-background=([a-z]+)\]$/,
    text: 1,
    highlight: 2,
  },
  {
    name: "colored text on a cell's background",
    pattern: /^\.zre__doc :is\(td, th\)\[data-background=([a-z]+)\] span\[data-palette=([a-z]+)\]$/,
    text: 2,
    highlight: 1,
  },
  {
    name: "a plain highlight in a cell's colored text",
    pattern: /^\.zre__doc :is\(td, th\)\[data-color=([a-z]+)\] mark:not\(\[data-palette\]\)$/,
    text: 1,
    highlight: null,
  },
];

const READ_VIEW_FORMS: readonly Form[] = [
  {
    name: 'a highlight in colored text',
    pattern: /^\.zdoc-view \.zdoc-color-([a-z]+) mark\.zdoc-highlight-([a-z]+)$/,
    text: 1,
    highlight: 2,
  },
  {
    name: "a highlight in a cell's colored text",
    pattern: /^\.zdoc-view \.zdoc-cell-color-([a-z]+) mark\.zdoc-highlight-([a-z]+)$/,
    text: 1,
    highlight: 2,
  },
  {
    name: "a cell's text color on its background",
    pattern: /^\.zdoc-view \.zdoc-cell-color-([a-z]+)\.zdoc-cell-bg-([a-z]+)$/,
    text: 1,
    highlight: 2,
  },
  {
    name: "colored text on a cell's background",
    pattern: /^\.zdoc-view \.zdoc-cell-bg-([a-z]+) \.zdoc-color-([a-z]+)$/,
    text: 2,
    highlight: 1,
  },
  {
    name: 'a plain highlight in colored text',
    pattern: /^\.zdoc-view \.zdoc-color-([a-z]+) mark:not\(\[class\]\)$/,
    text: 1,
    highlight: null,
  },
  {
    name: "a plain highlight in a cell's colored text",
    pattern: /^\.zdoc-view \.zdoc-cell-color-([a-z]+) mark:not\(\[class\]\)$/,
    text: 1,
    highlight: null,
  },
];

const BASE_PREFIX: Readonly<Record<string, Base>> = {
  ':root:not([data-theme=dark])': 'light',
  ':root[data-theme=dark]': 'dark',
};

/**
 * The pairs a compiled stylesheet overrides, per form and base: every rule
 * whose only declaration is the theme's text color, read selector by selector.
 * A selector of no known form, or a fallback other than its base's, is kept
 * apart so the spec names it.
 */
function overrides(css: string, forms: readonly Form[]) {
  const pairs = new Map<string, string[]>();
  const strays: string[] = [];
  const rules = css.matchAll(/([^{};]+)\{\s*color: var\(--ze-text, (#[0-9a-f]{6})\);\s*\}/g);
  for (const [, selectors, fallback] of rules) {
    // Split at the list's commas, not those inside :is(td, th).
    for (const selector of selectors.split(/,(?![^()]*\))/).map((part) => part.trim())) {
      const prefix = Object.keys(BASE_PREFIX).find((candidate) => selector.startsWith(`${candidate} `));
      const base = prefix ? BASE_PREFIX[prefix] : undefined;
      const rest = prefix ? selector.slice(prefix.length + 1) : selector;
      const form = forms.find((candidate) => candidate.pattern.test(rest));
      const match = form?.pattern.exec(rest);
      if (!base || !form || !match || fallback !== FALLBACK[base]) {
        if (base || form) {
          strays.push(`${selector} (${fallback})`);
        }
        continue;
      }
      const key = `${form.name} / ${base}`;
      const highlight = form.highlight === null ? 'yellow' : match[form.highlight];
      pairs.set(key, [...(pairs.get(key) ?? []), `${match[form.text]}/${highlight}`]);
    }
  }
  return { pairs, strays };
}

/**
 * What each form must override on each base: every unreadable pair, or the
 * yellow ones for a plain highlight. A form with none writes no rule there.
 */
function expected(colors: ReadonlyMap<string, Shades>, forms: readonly Form[]): Map<string, string[]> {
  return new Map(
    forms
      .flatMap((form) =>
        BASES.map((base) => {
          const all = unreadable(colors, base);
          return [
            `${form.name} / ${base}`,
            form.highlight === null ? all.filter((pair) => pair.endsWith('/yellow')) : all,
          ] as const;
        }),
      )
      .filter(([, pairs]) => pairs.length > 0),
  );
}

const sorted = (map: ReadonlyMap<string, string[]>) =>
  Object.fromEntries(
    [...map].map(([key, pairs]): [string, string[]] => [key, [...pairs].sort()]).sort(([a], [b]) => a.localeCompare(b)),
  );

describe('the palette contrast overrides', () => {
  const colors = palette();
  let editorCss = '';
  let readViewCss = '';

  beforeAll(() => {
    const css = (file: string) => compile(join(__dirname, file), { loadPaths: LOAD_PATHS, style: 'expanded' }).css;
    editorCss = css('../scss/editor.scss');
    readViewCss = css('../node_modules/@codertapsu/editor-render/scss/content.scss');
  });

  it('reads the whole palette map: 9 tokens', () => {
    expect([...colors.keys()]).toEqual(['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']);
  });

  it('finds the pairs under 4.5:1: 7 of 81 on the light bases, 30 on the dark ones', () => {
    expect(unreadable(colors, 'light')).toHaveLength(7);
    expect(unreadable(colors, 'dark')).toHaveLength(30);
  });

  // An app that maps --ze-text to its themes' own text colors keeps each at 4.5:1 on every highlight too.
  it('draws them in a text color that keeps 4.5:1 on every highlight: the default of each base', () => {
    for (const base of BASES) {
      const worst = Math.min(...[...colors.values()].map((shades) => contrast(FALLBACK[base], shades[base].highlight)));
      expect({ base, readable: worst >= 4.5 }).toEqual({ base, readable: true });
    }
  });

  it('overrides exactly those pairs in the editor, in text and in table cells', () => {
    const { pairs, strays } = overrides(editorCss, EDITOR_FORMS);

    expect(strays).toEqual([]);
    expect(sorted(pairs)).toEqual(sorted(expected(colors, EDITOR_FORMS)));
  });

  it('overrides exactly those pairs in the read view, in text and in table cells', () => {
    const { pairs, strays } = overrides(readViewCss, READ_VIEW_FORMS);

    expect(strays).toEqual([]);
    expect(sorted(pairs)).toEqual(sorted(expected(colors, READ_VIEW_FORMS)));
  });

  it('comes after the colors it overrides, which a dark cell matches as specifically', () => {
    const last = (css: string, selector: string) => css.lastIndexOf(selector);

    expect(
      last(readViewCss, ':root[data-theme=dark] .zdoc-view .zdoc-cell-color-red.zdoc-cell-bg-yellow'),
    ).toBeGreaterThan(last(readViewCss, ':root[data-theme=dark] .zdoc-view .zdoc-table .zdoc-cell-color-red'));
    expect(
      last(
        editorCss,
        ':root[data-theme=dark] .zre__doc :is(td, th)[data-color=red]:is(td, th)[data-background=yellow]',
      ),
    ).toBeGreaterThan(last(editorCss, ':root[data-theme=dark] .zre__doc :is(td, th)[data-color=red] {'));
  });
});
