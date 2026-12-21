/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The outline's look (useOutline): its panel a column of its own beside a
// wide editor, sticky as the page scrolls, its entries and Close 44px
// targets with a ring for keyboard focus, and the heading where the reader is
// tinted, not ringed: a ring reads as focus.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];

/** Each rule of a stylesheet (no nesting left): its selectors, and its declarations. */
function rules(stylesheet: string): { selectors: string[]; body: string }[] {
  return Array.from(stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    body: body ?? '',
  }));
}

describe("the outline's look", () => {
  const all = rules(compile(join(__dirname, '../scss/editor.scss'), { loadPaths: LOAD_PATHS, style: 'expanded' }).css);
  /** The selectors that give what `selector` names this declaration. */
  const giving = (selector: string, declaration: string) =>
    all
      .filter((rule) => rule.body.includes(declaration))
      .flatMap((rule) => rule.selectors)
      .filter((each) => each.endsWith(selector));

  it('takes a column of its own only while the panel shows, adding no height to the editor', () => {
    expect(giving('.zre--outline', 'display: grid;')).toEqual(['.zre--outline']);
    expect(giving('.zre--outline > *', 'grid-column: 1;')).toEqual(['.zre--outline > *']);
    expect(giving('.zre-outline--panel', 'grid-column: 2;')).toEqual(['.zre--outline > .zre-outline--panel']);
    expect(giving('.zre-outline--panel', 'contain: size;')).toEqual(['.zre--outline > .zre-outline--panel']);
  });

  it('stays in sight as the page scrolls, under what the host keeps at the top, in a frame', () => {
    expect(giving('.zre-outline__frame', 'position: sticky;')).toEqual(['.zre-outline__frame']);
    expect(giving('.zre-outline__frame', 'top: calc(var(--ze-page-inset-top, 0px) + 16px);')).toEqual([
      '.zre-outline__frame',
    ]);
    expect(giving('.zre-outline__frame', 'border-radius: 8px;')).toEqual(['.zre-outline__frame']);
    expect(giving('.zre-outline__list', 'overflow-y: auto;')).toEqual(['.zre-outline__frame > .zre-outline__list']);
    // A heading gone to stops under it too.
    const margin = 'scroll-margin-top: calc(var(--ze-page-inset-top, 0px) + 24px);';
    expect(all.filter((rule) => rule.body.includes(margin)).map((rule) => rule.selectors.join(','))).toEqual([
      '.zre__doc :is(h1,h2,h3)',
    ]);
  });

  it('gives its entries and Close 44 px and a ring for keyboard focus', () => {
    for (const target of ['.zre-outline__entry', '.zre-outline__close']) {
      expect(giving(target, 'min-height: 44px;')).toEqual([target]);
      expect(giving(`${target}:focus-visible`, 'outline: 2px solid')).toEqual([`${target}:focus-visible`]);
    }
  });

  it('tints the heading where the reader is, and sets an untitled one apart', () => {
    const current = '.zre-outline__entry[aria-current=location]';
    expect(giving(current, 'background: var(--ze-accent-soft')).toEqual([current]);
    expect(giving(current, 'outline')).toEqual([]);
    expect(giving('.zre-outline__entry[data-untitled]', 'font-style: italic;')).toEqual([
      '.zre-outline__entry[data-untitled]',
    ]);
  });
});
