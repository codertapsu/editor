/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The editor's icons are SVGs one em square (icons/icon-paths.ts), every one
// 24px: the size the app's icon font drew them at. The editor's own sizes for
// them never applied, as the font's class, outside any cascade layer, won over
// them. Nothing overrides the editor's rules now, so a size set on an icon
// anywhere would change it: only the one rule sets an icon's box.

const LOAD_PATHS = [join(__dirname, '../../node_modules')];
const css = compile(join(__dirname, '../../scss/editor.scss'), {
  loadPaths: LOAD_PATHS,
  style: 'expanded',
}).css;

const FORCED_COLORS = '@media (forced-colors: active)';

/** The stylesheet's text inside the first block `prelude` opens, and its text without that block. */
function cutFirst(text: string, prelude: string): { inside: string; outside: string } {
  const start = text.indexOf(`${prelude} {`);
  const open = text.indexOf('{', start);
  let depth = 0;
  for (let at = open; start >= 0 && at < text.length; at++) {
    depth += text[at] === '{' ? 1 : text[at] === '}' ? -1 : 0;
    if (depth === 0) {
      return { inside: text.slice(open + 1, at), outside: text.slice(0, start) + text.slice(at + 1) };
    }
  }
  return { inside: '', outside: text };
}

/** The same for every block `prelude` opens. */
function cut(text: string, prelude: string): { inside: string; outside: string } {
  let { inside, outside } = cutFirst(text, prelude);
  for (let next = cutFirst(outside, prelude); next.inside; next = cutFirst(outside, prelude)) {
    inside += next.inside;
    outside = next.outside;
  }
  return { inside, outside };
}

/** Every rule (inside its layer or media query): its selectors, and its declarations by property. */
const rules = (text: string) =>
  Array.from(text.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, prelude, body]) => ({
    // A statement before the rule (`@layer a, b;`) is not its selector.
    selectors: ((prelude ?? '').split(';').pop() ?? '').trim().split(/\s*,\s*/),
    declarations: Object.fromEntries(
      Array.from((body ?? '').matchAll(/([-a-z]+):\s*([^;]+);/g), ([, property, value]) => [property, value.trim()]),
    ),
  }));

const { inside, outside } = cut(css, FORCED_COLORS);
const RULES = rules(outside);
const FORCED = rules(inside);

/** An icon is what the selector picks: its last compound names the class every icon has, or one only icons have. */
const ICON = /^svg(?![\w-])|\.(zre-icon|zre-dock__opens|zre-embed__icon)(?![\w-])/;
const subject = (selector: string) => selector.split(/\s*[\s>+~]\s*/).pop() ?? '';

/** What sizes or places an icon's box. */
const BOX =
  /^(display|font|font-size|zoom|transform|scale|vertical-align|padding(-[a-z]+)*|(min-|max-)?(width|height|inline-size|block-size))$/;

describe("the editor's icons", () => {
  it('are one em square, 24px, on the baseline, in the text color', () => {
    expect(RULES.filter((rule) => rule.selectors.includes('.zre-icon')).map((rule) => rule.declarations)).toEqual([
      {
        display: 'inline-block',
        width: '1em',
        height: '1em',
        overflow: 'hidden',
        'font-size': '24px',
        'vertical-align': 'baseline',
        fill: 'currentColor',
      },
    ]);
  });

  it('have their box from that rule only', () => {
    const others = [...RULES, ...FORCED].flatMap(({ selectors, declarations }) =>
      selectors
        .filter((selector) => selector !== '.zre-icon' && ICON.test(subject(selector)))
        .flatMap((selector) =>
          Object.keys(declarations)
            .filter((property) => BOX.test(property))
            .map((property) => `${selector} { ${property} }`),
        ),
    );
    expect(others).toEqual([]);
    // The rules that do reach an icon: a color, a margin, a grid area.
    expect(RULES.some(({ selectors }) => selectors.includes('.zre-dock__opens.zre-icon'))).toBe(true);
  });

  // The browser leaves an svg's own color as it is in forced colors, where it
  // forced the font's glyphs to their text's: an icon takes its parent's.
  it('take, in forced colors, the color their text is forced to', () => {
    expect(FORCED.filter(({ selectors }) => selectors.some((selector) => ICON.test(subject(selector))))).toEqual([
      { selectors: ['.zre-icon'], declarations: { color: 'inherit !important' } },
    ]);
  });
});
