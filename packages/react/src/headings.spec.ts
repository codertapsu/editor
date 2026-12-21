/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The editor draws its headings as the read view does: bold, at the same
// sizes, with the same margins and line height. Tailwind's preflight sets
// every heading's weight to inherit, so one drawn without its own weight came
// out as plain text, only larger. Not the read view's scroll-margin-top: it
// places a heading that view's table of contents moves focus to, where the
// editor's moves the caret and ProseMirror scrolls with its own margins. Nor
// its break-after, which keeps a heading on the page of what follows it when
// the read view is printed.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];
const css = (file: string) => compile(join(__dirname, file), { loadPaths: LOAD_PATHS, style: 'expanded' }).css;

/** Every declaration the stylesheet gives `selector` exactly, by property: a later rule's wins. */
function style(stylesheet: string, selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, selectors, body] of stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!(selectors ?? '').split(',').some((part) => part.trim() === selector)) {
      continue;
    }
    for (const declaration of (body ?? '').split(';')) {
      const colon = declaration.indexOf(':');
      if (colon > 0) {
        found[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim();
      }
    }
  }
  return found;
}

const READ_VIEW_ONLY = new Set(['scroll-margin-top', 'break-after']);

describe("the editor's headings", () => {
  let readView = '';
  let editor = '';

  beforeAll(() => {
    readView = css('../node_modules/@codertapsu/editor-render/scss/content.scss');
    editor = css('../scss/editor.scss');
  });

  it.each(['h1', 'h2', 'h3'])("are drawn as the read view's %s", (level) => {
    const inReadView = Object.fromEntries(
      Object.entries(style(readView, `.zdoc-view ${level}`)).filter(([property]) => !READ_VIEW_ONLY.has(property)),
    );
    expect(inReadView['font-weight']).toBe('700');
    expect(style(editor, `.zre__doc ${level}`)).toEqual(inReadView);
  });
});
