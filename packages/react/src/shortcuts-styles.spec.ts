/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The lists of shortcuts' look (useShortcuts): a chord framed as a key, in
// the list and at the end of More's entry; the search a 44px field that stays
// in view while the list scrolls under it; the list, and the typing tips that
// take focus as they open, ringed for keyboard focus; each row 44px high.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];

/** Each rule of a stylesheet (no nesting left): its selectors, and its declarations. */
function rules(stylesheet: string): { selectors: string[]; body: string }[] {
  return Array.from(stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    body: body ?? '',
  }));
}

describe("the shortcuts' look", () => {
  const all = rules(compile(join(__dirname, '../scss/editor.scss'), { loadPaths: LOAD_PATHS, style: 'expanded' }).css);
  /** The selectors that give what `selector` names this declaration. */
  const giving = (selector: string, declaration: string) =>
    all
      .filter((rule) => rule.body.includes(declaration))
      .flatMap((rule) => rule.selectors)
      .filter((each) => each.endsWith(selector));

  it('frames a chord as a key, in the list and at the end of the More entry', () => {
    for (const key of ['.zre-key', '.zre-sheet__keys']) {
      expect(giving(key, 'border: 1px solid var(--ze-border, #e5e7eb);')).toEqual([key]);
      expect(giving(key, 'border-radius: 8px;')).toEqual([key]);
      expect(giving(key, 'white-space: nowrap;')).toEqual([key]);
    }
    expect(giving('.zre-sheet__keys', 'margin-inline-start: auto;')).toEqual(['.zre-sheet__keys']);
  });

  it('keeps the search a 44 px field in view while the list scrolls under it, a stop of Tab with a ring', () => {
    expect(giving('.zre-link-sheet__input', 'min-height: 44px;')).toEqual(['.zre-link-sheet__input']);
    expect(giving('.zre-shortcuts--scroll', 'overflow-y: auto;')).toEqual(['.zre-shortcuts--scroll']);
    expect(giving('.zre-shortcuts--scroll', 'max-height: min(52vh, 440px);')).toEqual(['.zre-shortcuts--scroll']);
    expect(giving(':focus-visible', 'outline: 2px solid').filter((each) => each.includes('zre-shortcuts'))).toEqual([
      '.zre-shortcuts--scroll:focus-visible',
      '.zre-shortcuts--tips:focus-visible',
    ]);
  });

  it('gives each row 44 px, its keys wrapping under its name where they do not fit', () => {
    expect(giving('.zre-shortcuts__row', 'min-height: 44px;')).toEqual(['.zre-shortcuts__row']);
    expect(giving('.zre-shortcuts__row', 'flex-wrap: wrap;')).toEqual(['.zre-shortcuts__row']);
    // What is typed keeps its spaces.
    expect(giving('.zre-shortcuts__example', 'white-space: pre-wrap;')).toEqual(['.zre-shortcuts__example']);
  });
});
