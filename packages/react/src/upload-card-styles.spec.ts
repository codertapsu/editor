/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// An upload's card (UploadCard), narrow as on a phone: once its upload has
// failed, Retry and Remove go on a line of their own, under its words, so
// that its reason keeps to one line and its name is not cut to a few
// letters. A wide card, a card still on its way and a slider's card, a
// column already, are as they were. In a column narrower than both buttons,
// a table's, each goes on a line of its own. The e2e tests (media.spec.ts)
// see the card laid out on a screen 360 pixels wide, and in such a column.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];

/** Each rule of a stylesheet (no nesting left): its selectors, and its declarations. */
function rules(stylesheet: string): { selectors: string[]; body: string }[] {
  return Array.from(stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    body: body ?? '',
  }));
}

// The query that tells a narrow card, and what is inside it.
const NARROW = /@container zre-upload \(max-width: 28em\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/;

describe("an upload card's look", () => {
  const css = compile(join(__dirname, '../scss/editor.scss'), { loadPaths: LOAD_PATHS, style: 'expanded' }).css;
  const narrow = css.match(NARROW)?.[1] ?? '';
  // What holds at any width: the stylesheet without the narrow card's rules.
  const all = rules(css.replace(NARROW, ''));
  /** The selectors that give what `selector` names this declaration, in `from`. */
  const giving = (selector: string, declaration: string, from = all) =>
    from
      .filter((rule) => rule.body.includes(declaration))
      .flatMap((rule) => rule.selectors)
      .filter((each) => each.endsWith(selector));

  it('reads its own width, which it takes from where it is, never from its words', () => {
    expect(giving('.zre-upload', 'container: zre-upload / inline-size;')).toEqual(['.zre__doc .zre-upload']);
  });

  it('lets its buttons go under its words, which only take what the row leaves them', () => {
    expect(giving('.zre-upload', 'flex-wrap: wrap;')).toEqual(['.zre__doc .zre-upload']);
    // A long name is cut short: it never pushes the buttons under the words.
    expect(giving('.zre-upload__body', 'flex: 1 1 0;')).toEqual(['.zre__doc .zre-upload__body']);
    expect(giving('.zre-upload__actions', 'flex-basis')).toEqual([]);
  });

  it("puts each of its buttons on a line of its own in a column narrower than both, a table's", () => {
    expect(giving('.zre-upload__actions', 'flex-wrap: wrap;')).toEqual(['.zre__doc .zre-upload__actions']);
  });

  it("puts a failed upload's buttons on a line of their own, at its end, once it is narrow", () => {
    const failed = '.zre__doc .zre-upload[data-phase=failed] > .zre-upload__actions';
    expect(rules(narrow)).toEqual([{ selectors: [failed], body: expect.any(String) }]);
    expect(giving('.zre-upload__actions', 'flex-basis: 100%;', rules(narrow))).toEqual([failed]);
    expect(giving('.zre-upload__actions', 'justify-content: flex-end;', rules(narrow))).toEqual([failed]);
  });

  it("leaves a slider's card a column, which reads no width and never wraps", () => {
    const slide = 'div[data-type=carousel] > .zre-upload';
    expect(giving(slide, 'container: none;')).toEqual([`.zre__doc ${slide}`]);
    expect(giving(slide, 'flex-wrap: nowrap;')).toEqual([`.zre__doc ${slide}`]);
    expect(giving(slide, 'flex-direction: column;')).toEqual([`.zre__doc ${slide}`]);
  });

  it('keeps its buttons 44 px targets, ringed for keyboard focus', () => {
    expect(giving('.zre-upload__action', 'min-height: 44px;')).toEqual(['.zre__doc .zre-upload__action']);
    expect(giving('.zre-upload__action', 'min-width: 44px;')).toEqual(['.zre__doc .zre-upload__action']);
    expect(
      giving(
        '.zre-upload__action:focus-visible',
        'outline: 2px solid var(--ze-focus-ring, var(--ze-accent, #0a7cff));',
      ),
    ).toEqual(['.zre__doc .zre-upload__action:focus-visible']);
  });
});
