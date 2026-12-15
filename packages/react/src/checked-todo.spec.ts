/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// A ticked to-do is crossed out and greyed while editing as it is in the read
// view: its own paragraphs only. Whatever is indented under an item (a
// sub-to-do, a list, code, a quote) sits in the same div as the item's own
// line, and a line-through set on that div is drawn across every line inside
// it, ticked or not.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];
const css = (file: string) => compile(join(__dirname, file), { loadPaths: LOAD_PATHS, style: 'expanded' }).css;

/** Every rule of a stylesheet, as its selectors and its declarations. */
function rules(stylesheet: string): { selectors: string[]; declarations: string[] }[] {
  return [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    declarations: (body ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean),
  }));
}

/** The declarations of the first rule whose selector list holds `selector` exactly. */
function declarations(stylesheet: string, selector: string): string[] {
  const rule = rules(stylesheet).find(({ selectors }) => selectors.includes(selector));
  if (!rule) {
    throw new Error(`no rule for ${selector}`);
  }
  return rule.declarations;
}

const OWN_LINES = '.zre__doc ul[data-type=taskList] > li[data-checked=true] > div > p';
const READ_VIEW_OWN_LINES = '.zdoc-view .zdoc-task--checked > .zdoc-task__body > p';

describe('a ticked to-do while editing', () => {
  let readView = '';
  let editor = '';

  beforeAll(() => {
    readView = css('../node_modules/@codertapsu/editor-render/scss/content.scss');
    editor = css('../scss/editor.scss');
  });

  it("greys and crosses out its own paragraphs with the read view's declarations", () => {
    const inReadView = declarations(readView, READ_VIEW_OWN_LINES);
    expect(inReadView).toContain('text-decoration: line-through');
    expect(declarations(editor, OWN_LINES)).toEqual(inReadView);
  });

  it('greys and crosses out nothing else, so what is indented under it keeps its own look', () => {
    const onToDos = rules(editor)
      .filter(({ declarations }) =>
        declarations.some((declaration) => /^(color|text-decoration[\w-]*):/.test(declaration)),
      )
      .flatMap(({ selectors }) => selectors)
      .filter((selector) => selector.includes('taskList') || selector.includes('data-checked'));
    expect(onToDos).toEqual([OWN_LINES]);
  });
});
