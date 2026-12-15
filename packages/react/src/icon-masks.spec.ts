/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'sass';

import { ICON_PATHS, ICON_VIEW_BOX } from './icons/icon-paths.js';

// The read view draws its icons as masks (its markup is made to pass a strict
// sanitizer, which takes <svg> out): the outlines of _icon-masks.scss, the
// editor's own (icons/icon-paths.ts), each written beside its -webkit- twin.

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

const { inside, outside } = cut(css, FORCED_COLORS);

/** The declarations of a block's body, by property. */
const declarations = (body: string): Record<string, string> =>
  Object.fromEntries(
    Array.from(body.matchAll(/([-a-z]+):\s*([^;]+);/g), ([, property, value]) => [property, value.trim()]),
  );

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
    expect(rule('.zdoc-view .zdoc-icon')).toEqual({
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
  });

  it("draw the editor's outlines, the same in both properties", () => {
    expect(MASKS).toEqual(['chevron-left', 'chevron-right', 'play-circle']);
    for (const name of MASKS) {
      const masks = rule(`.zdoc-view .zdoc-icon--${name}`);
      expect(Object.keys(masks)).toEqual(['-webkit-mask-image', 'mask-image']);
      expect(masks['mask-image']).toBe(masks['-webkit-mask-image']);
      expect(drawn(masks['mask-image'] ?? '')).toEqual({
        viewBox: ICON_VIEW_BOX,
        d: ICON_PATHS[name.replace(/-/g, '_') as keyof typeof ICON_PATHS],
      });
    }
  });

  // Forced colors would paint a mask's background in the page's color, where
  // they forced the font's glyphs to their text's: each icon takes that color.
  it("take, in forced colors, the color the font's glyph was forced to: the text's, a button's or a link's", () => {
    expect(css.split(FORCED_COLORS).length - 1).toBe(1);
    expect(
      Array.from(inside.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selector, body]) => ({
        selector: (selector ?? '').trim(),
        declarations: declarations(body ?? ''),
      })),
    ).toEqual([
      {
        selector: '.zdoc-view .zdoc-icon',
        declarations: { 'forced-color-adjust': 'none', 'background-color': 'CanvasText' },
      },
      { selector: '.zdoc-view button .zdoc-icon', declarations: { 'background-color': 'ButtonText' } },
      { selector: '.zdoc-view a .zdoc-icon', declarations: { 'background-color': 'LinkText' } },
    ]);
  });
});
