/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The template sheet's look (useTemplates): drawn as version history is, its
// body scrolling between the header and Insert. The body takes focus as the
// sheet opens, for a screen reader to start there, and is no control: no ring
// round it, though from "/" focus comes from the text, and a browser draws one
// there as for the keys.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];

/** Each rule of a stylesheet (no nesting left): its selectors, and its declarations. */
function rules(stylesheet: string): { selectors: string[]; body: string }[] {
  return Array.from(stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    body: body ?? '',
  }));
}

describe("the template sheet's look", () => {
  const all = rules(compile(join(__dirname, '../scss/editor.scss'), { loadPaths: LOAD_PATHS, style: 'expanded' }).css);
  /** The selectors that give what `selector` names this declaration. */
  const giving = (selector: string, declaration: string) =>
    all
      .filter((rule) => rule.body.includes(declaration))
      .flatMap((rule) => rule.selectors)
      .filter((each) => each.endsWith(selector));

  it('scrolls its body between the header and Insert, with no ring round the body, which is no control', () => {
    expect(giving('.zre-templates__body', 'overflow-y: auto;')).toEqual(['.zre-templates__body']);
    // None from the browser either, which draws one where focus came from the keys, or from the text.
    expect(giving('.zre-templates__body', 'outline: none;')).toEqual(['.zre-templates__body']);
    expect(all.flatMap((rule) => rule.selectors).filter((each) => each.includes('.zre-templates__body:'))).toEqual([]);
    // Version history's body keeps its ring for keyboard focus.
    expect(giving('.zre-history__body:focus-visible', 'outline: 2px solid')).toEqual([
      '.zre-history__body:focus-visible',
    ]);
  });
});
