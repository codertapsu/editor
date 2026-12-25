/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// With the keyboard down, the dock stands where the app's bottom bar was,
// and the "+" sheet rises from the screen's bottom edge: both keep clear of
// an iPhone's home indicator by the inset the host gives the editor,
// --ze-safe-area-bottom (an app maps the inset its own bottom bar reads).
// Read from env() only where the host gives none. A sheet that takes the
// whole screen, or all the keyboard leaves of it, keeps clear of the status
// bar the same way, by --ze-safe-area-top.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];
const INSET = 'var(--ze-safe-area-bottom, env(safe-area-inset-bottom, 0px))';

/** Each rule of a stylesheet (no nesting left): its selectors, and its declarations. */
function rules(stylesheet: string): { selectors: string[]; body: string }[] {
  return Array.from(stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    body: body ?? '',
  }));
}

describe("the editor's room for an iPhone's home indicator", () => {
  const all = rules(compile(join(__dirname, '../scss/editor.scss'), { loadPaths: LOAD_PATHS, style: 'expanded' }).css);
  const body = (selector: string) => all.find((rule) => rule.selectors.includes(selector))?.body ?? '';

  it("keeps the dock, the keyboard down, above it by the app's inset", () => {
    expect(body('.zre-dock--keyboard[data-keyboard=closed]')).toContain(`padding-bottom: ${INSET};`);
  });

  it("keeps the sheet's last item above it by the app's inset", () => {
    expect(body('.zre-sheet__panel')).toContain(`padding: 8px 12px calc(12px + ${INSET});`);
  });

  it("keeps a full-screen sheet's header below the status bar by the app's top inset", () => {
    const panel = all.filter((rule) => rule.selectors.includes('.zre-sheet--full .zre-sheet__panel'));

    expect(panel.map((rule) => rule.body).join('')).toContain(
      'padding-top: calc(8px + var(--ze-safe-area-top, env(safe-area-inset-top, 0px)));',
    );
  });

  it.each([
    ['', 'max-height: min(70vh, '],
    ['.zre-sheet--tall', 'max-height: min(90vh, '],
    ['.zre-sheet--large', 'height: min(80vh, 100% - 32px, '],
  ])(
    'keeps a sheet over the keyboard below the status bar by the same inset, however long its list: %s',
    (size, limit) => {
      expect(body(`${size}.zre-sheet--keyboard .zre-sheet__panel`)).toContain(
        `${limit}var(--sheet-room, 100%) - var(--ze-safe-area-top, env(safe-area-inset-top, 0px)));`,
      );
    },
  );

  it('has a full-screen sheet end at the keyboard, its header still on the screen', () => {
    const panel = body('.zre-sheet--full.zre-sheet--keyboard .zre-sheet__panel');

    expect(panel).toContain('height: min(100%, var(--sheet-visible, 100%));');
    expect(panel).toContain('transform: translate3d(0, var(--sheet-shift-end, 0px), 0);');
  });

  it('reads the inset nowhere else from env() alone', () => {
    const raw = all.flatMap((rule) =>
      Array.from(rule.body.matchAll(/env\(safe-area-inset-bottom[^)]*\)/g), (match) => ({
        rule: rule.selectors.join(', '),
        inToken: rule.body.includes(`var(--ze-safe-area-bottom, ${match[0]}`),
      })),
    );

    expect(raw.filter((use) => !use.inToken)).toEqual([]);
  });
});
