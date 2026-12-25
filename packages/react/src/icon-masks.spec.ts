/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'sass';

import { ICON_PATHS, ICON_VIEW_BOX } from './icons/icon-paths.js';

// The read view draws its icons as masks (its markup is made to pass a strict
// sanitizer, which takes <svg> out): the outlines of _icon-masks.scss, the
// editor's own (icons/icon-paths.ts) where the editor has the icon, each
// written beside its -webkit- twin. So does the picture viewer, which is
// built on <body>, outside the read view's scope, under .zdoc-viewer.

const LOAD_PATHS = [join(__dirname, '../node_modules')];
const css = compile(join(__dirname, '../node_modules/@codertapsu/editor-render/scss/content.scss'), {
  loadPaths: LOAD_PATHS,
  style: 'expanded',
}).css;
const MASKS = Array.from(
  readFileSync(join(__dirname, '../node_modules/@codertapsu/editor-render/scss/_icon-masks.scss'), 'utf8').matchAll(
    /^\$([a-z0-9-]+):/gm,
  ),
  ([, name]) => name,
);

const FORCED_COLORS = '@media (forced-colors: active)';

/** Where each icon is drawn: in the read view (.zdoc-view), in the picture viewer (.zdoc-viewer), or in both. */
const DRAWN_IN: Readonly<Record<string, readonly string[]>> = {
  add: ['.zdoc-viewer'],
  'chevron-left': ['.zdoc-view', '.zdoc-viewer'],
  'chevron-right': ['.zdoc-view', '.zdoc-viewer'],
  close: ['.zdoc-viewer'],
  description: ['.zdoc-view'],
  draw: ['.zdoc-view'],
  event: ['.zdoc-view'],
  'event-note': ['.zdoc-view'],
  'fit-screen': ['.zdoc-viewer'],
  folder: ['.zdoc-view'],
  'play-circle': ['.zdoc-view'],
  remove: ['.zdoc-viewer'],
  'task-alt': ['.zdoc-view'],
};

/** The stylesheet's text inside the first block `prelude` opens, and its text without that block. */
function cut(text: string, prelude: string): { inside: string; outside: string } {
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

/** What the stylesheet says in forced colors, a block each, and the rest of it. */
const forced: string[] = [];
let outside = css;
for (let next = cut(css, FORCED_COLORS); next.inside; next = cut(outside, FORCED_COLORS)) {
  forced.push(next.inside);
  outside = next.outside;
}
// Of the icons: the read view's first, then the viewer's.
const [inside = '', viewerInside = '', ...more] = forced.filter((block) => block.includes('.zdoc-icon'));

/** The declarations of a block's body, by property. */
const declarations = (body: string): Record<string, string> =>
  Object.fromEntries(
    Array.from(body.matchAll(/([-a-z]+):\s*([^;]+);/g), ([, property, value]) => [property, value.trim()]),
  );

/** Each rule of a block's body: its selector and its declarations. */
const rules = (body: string): { selector: string; declarations: Record<string, string> }[] =>
  Array.from(body.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selector, inner]) => ({
    selector: (selector ?? '').trim(),
    declarations: declarations(inner ?? ''),
  }));

/** The declarations of the rule with exactly this selector, outside forced colors. */
function rule(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return declarations(new RegExp(`(?:^|\\n)\\s*${escaped} \\{([^}]*)\\}`).exec(outside)?.[1] ?? '');
}

/** The outline a mask's data URI draws, and the box it is drawn in. */
function drawn(url: string): { viewBox?: string; d?: string } {
  const svg = decodeURIComponent(/^url\("data:image\/svg\+xml,(.*)"\)$/.exec(url)?.[1] ?? '');
  return { viewBox: /viewBox='([^']+)'/.exec(svg)?.[1], d: /<path d='([^']+)'\/>/.exec(svg)?.[1] };
}

describe("the read view's icons", () => {
  it('are one em square in the text color, 24px, each mask property beside its -webkit- twin', () => {
    for (const scope of ['.zdoc-view', '.zdoc-viewer']) {
      expect(rule(`${scope} .zdoc-icon`)).toEqual({
        display: 'inline-block',
        width: '1em',
        height: '1em',
        'font-size': '24px',
        'background-color': 'currentColor',
        '-webkit-mask-repeat': 'no-repeat',
        'mask-repeat': 'no-repeat',
        '-webkit-mask-size': '100% 100%',
        'mask-size': '100% 100%',
      });
    }
  });

  // Two of the viewer's icons (close, and the fit's) are not the editor's: the font's outlines, as
  // scripts/icons.mjs wrote them, in the same box.
  it("draw the editor's outlines where it has the icon, the same in both properties", () => {
    expect(MASKS).toEqual(Object.keys(DRAWN_IN));
    for (const name of MASKS) {
      for (const scope of DRAWN_IN[name] ?? []) {
        const masks = rule(`${scope} .zdoc-icon--${name}`);
        expect(Object.keys(masks), `${scope} ${name}`).toEqual(['-webkit-mask-image', 'mask-image']);
        expect(masks['mask-image']).toBe(masks['-webkit-mask-image']);
        const { viewBox, d } = drawn(masks['mask-image'] ?? '');
        const editor: string | undefined = ICON_PATHS[name.replace(/-/g, '_') as keyof typeof ICON_PATHS];
        expect({ viewBox, d }, name).toEqual({ viewBox: ICON_VIEW_BOX, d: editor ?? expect.stringMatching(/^m/) });
      }
    }
  });

  // Forced colors would paint a mask's background in the page's color, where
  // they forced the font's glyphs to their text's: each icon takes that color.
  it("take, in forced colors, the color the font's glyph was forced to: the text's, a button's or a link's", () => {
    expect(more).toEqual([]);
    expect(rules(inside)).toEqual([
      {
        selector: '.zdoc-view .zdoc-icon',
        declarations: { 'forced-color-adjust': 'none', 'background-color': 'CanvasText' },
      },
      { selector: '.zdoc-view button .zdoc-icon', declarations: { 'background-color': 'ButtonText' } },
      { selector: '.zdoc-view a .zdoc-icon', declarations: { 'background-color': 'LinkText' } },
    ]);
    // The viewer's are all on its buttons.
    expect(rules(viewerInside)).toEqual([
      {
        selector: '.zdoc-viewer .zdoc-icon',
        declarations: { 'forced-color-adjust': 'none', 'background-color': 'ButtonText' },
      },
    ]);
  });
});
