/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The read view draws its decorative lines (a quote's bar, a divider, a
// table's borders) in the theme's subtle border, as the editor does, and a
// to-do's box, which shows its state, in the secondary text color, which
// keeps 3:1 on every surface. Never in --border-color: only .button-chip and
// .link-card-primary declare it, so here it fell back to one light gray in
// every theme, a bright line on the dark ones.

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

describe("the read view's lines and boxes", () => {
  let readView = '';
  let editor = '';

  beforeAll(() => {
    readView = css('../node_modules/@codertapsu/editor-render/scss/content.scss');
    editor = css('../scss/editor.scss');
  });

  it('never reads --border-color', () => {
    expect(readView).not.toContain('var(--border-color');
  });

  it("draws a quote's bar, a divider and a table's borders in the subtle border, as the editor does", () => {
    const subtle = 'var(--ze-border, #e5e7eb)';

    expect(declarations(readView, '.zdoc-view .zdoc-quote')).toContain(`border-inline-start: 3px solid ${subtle}`);
    expect(declarations(editor, '.zre__doc blockquote')).toContain(`border-inline-start: 3px solid ${subtle}`);

    expect(declarations(readView, '.zdoc-view .zdoc-rule')).toContain(
      `border-top: 1px solid var(--zdoc-rule-color, ${subtle})`,
    );
    expect(declarations(editor, '.zre__doc hr')).toContain(`border-top: 1px solid var(--zdoc-rule-color, ${subtle})`);
    expect(declarations(readView, '.zdoc-view .zdoc-rule--gradient')).toContain(`var(--zdoc-rule-color, ${subtle})`);

    expect(declarations(readView, '.zdoc-view .zdoc-table td')).toContain(`border: 1px solid ${subtle}`);
    expect(declarations(editor, '.zre__doc td')).toContain(`border: 1px solid ${subtle}`);
  });

  it("draws a to-do's box, a state, in the secondary text color", () => {
    expect(declarations(readView, '.zdoc-view .zdoc-task__box')).toContain(
      'border: 1.5px solid var(--ze-text-muted, #6b7280)',
    );
  });
});
