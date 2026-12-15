/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The editor marks a bulleted or numbered list as the read view does: a disc,
// a circle for a bulleted list inside another at any depth, a number at every
// level. Tailwind's preflight takes every list's marker away, and only
// Tiptap's two lists get theirs back: a to-do list and the steps carry a
// data-type, the table of contents' own list its class, and they keep none.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];
const css = (file: string) => compile(join(__dirname, file), { loadPaths: LOAD_PATHS, style: 'expanded' }).css;

/** The declarations of the first rule whose selector list holds `selector` exactly. */
function declarations(stylesheet: string, selector: string): string {
  for (const [, selectors, body] of stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((selectors ?? '').split(',').some((part) => part.trim() === selector)) {
      return (body ?? '').trim();
    }
  }
  throw new Error(`no rule for ${selector}`);
}

const listStyle = (stylesheet: string, selector: string) =>
  /list-style: ([^;]+);/.exec(declarations(stylesheet, selector))?.[1];

describe("the editor's list markers", () => {
  let readView = '';
  let editor = '';

  beforeAll(() => {
    readView = css('../node_modules/@codertapsu/editor-render/scss/content.scss');
    editor = css('../scss/editor.scss');
  });

  it("are the read view's, on Tiptap's bulleted and numbered lists only", () => {
    for (const [inEditor, inReadView, marker] of [
      ['.zre__doc ul:not([data-type])', '.zdoc-view ul.zdoc-list', 'disc'],
      ['.zre__doc ul:not([data-type]) ul:not([data-type])', '.zdoc-view ul.zdoc-list ul.zdoc-list', 'circle'],
      ['.zre__doc ol:not([data-type]):not(.zdoc-toc__list)', '.zdoc-view ol.zdoc-list', 'decimal'],
    ] as const) {
      expect(listStyle(readView, inReadView)).toBe(marker);
      expect(listStyle(editor, inEditor)).toBe(marker);
    }
  });

  it("show on a list inside a to-do item: only the to-do list's own items are a row, which draws none", () => {
    expect(declarations(editor, '.zre__doc ul[data-type=taskList] > li')).toContain('display: flex');
    expect(() => declarations(editor, '.zre__doc ul[data-type=taskList] li')).toThrow('no rule');
  });
});
