/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The controls on the blocks themselves show on touch, and only in an
// editor that can be edited now. ProseMirror writes contenteditable="true"
// on the editor only then: not when it is read-only, and not while a note
// waits for its first sync. Keyed on that, a control never shows where a
// press on it would do nothing.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];
const EDITABLE = '.zre__doc[contenteditable=true]';

/** Each rule of a stylesheet (no nesting left): its selectors, and its declarations. */
function rules(stylesheet: string): { selectors: string[]; body: string }[] {
  return Array.from(stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    body: body ?? '',
  }));
}

describe('the controls on the blocks', () => {
  const all = rules(compile(join(__dirname, '../scss/editor.scss'), { loadPaths: LOAD_PATHS, style: 'expanded' }).css);
  /** The selectors that give what `selector` names this declaration. */
  const giving = (selector: string, declaration: string) =>
    all
      .filter((rule) => rule.body.includes(declaration))
      .flatMap((rule) => rule.selectors)
      .filter((each) => each.endsWith(selector));

  it("show a video's button, and keep room for it, only on touch in an editor that can be edited now", () => {
    expect(giving('.zre-media__more', 'display: inline-flex;')).toEqual([`.zre--touch ${EDITABLE} .zre-media__more`]);
    expect(giving('.zre-media--video', 'padding-top: 52px;')).toEqual([`.zre--touch ${EDITABLE} .zre-media--video`]);
  });

  it("hide a picture's resize handle in an editor that cannot be edited now", () => {
    expect(giving('.zre-media__handle', 'display: none;')).toContain(
      '.zre__doc:not([contenteditable=true]) .zre-media .zre-media__handle',
    );
  });

  it('show "Add step" after the last step and the "+" tab after the last title only on touch in an editor that can be edited now, as 44 px targets', () => {
    for (const add of ['.zre-step-add', '.zre-tab-add']) {
      expect(giving(add, 'min-height: 44px;')).toEqual([`.zre--touch ${EDITABLE} ${add}`]);
      expect(giving(`${add}:focus-visible`, 'outline: 2px solid')).toEqual([
        `.zre--touch ${EDITABLE} ${add}:focus-visible`,
      ]);
    }
    expect(giving('.zre-step-add', 'display: flex;')).toEqual([`.zre--touch ${EDITABLE} .zre-step-add`]);
    expect(giving('.zre-tab-add', 'display: inline-flex;')).toEqual([`.zre--touch ${EDITABLE} .zre-tab-add`]);
    expect(giving('.zre-tab-add', 'min-width: 44px;')).toEqual([`.zre--touch ${EDITABLE} .zre-tab-add`]);
    // Level with the titles' words, at the top of their row, not in its middle.
    expect(giving('.zre-tab-add', 'align-self: flex-start;')).toEqual([`.zre--touch ${EDITABLE} .zre-tab-add`]);
  });

  it('draw the line between steps down to the next step only, not to the button after the last', () => {
    expect(giving('::after', 'width: 1px;')).toEqual(['.zre__doc li[data-type=step]:not(:last-of-type)::after']);
  });

  it("show an image slider's bar only on touch in an editor that can be edited now, its buttons 44 px with a ring", () => {
    expect(giving('.zre-slider__bar', 'display: flex;')).toEqual([`.zre--touch ${EDITABLE} .zre-slider__bar`]);
    for (const control of ['.zre-slider__step', '.zre-slider__action', '.zre-slider__more']) {
      for (const size of ['min-width: 44px;', 'min-height: 44px;']) {
        expect(giving(control, size)).toEqual([`.zre--touch ${EDITABLE} .zre-slider__bar ${control}`]);
      }
      expect(giving(`${control}:focus-visible`, 'outline: 2px solid')).toEqual([
        `.zre--touch ${EDITABLE} .zre-slider__bar ${control}:focus-visible`,
      ]);
    }
  });

  it('outline a slider selected whole on its strip, inside the view that draws it', () => {
    expect(giving('div[data-type=carousel]', 'outline: 2px solid')).toEqual([
      '.zre__doc.ProseMirror-focused .zre-slider.ProseMirror-selectednode > div[data-type=carousel]',
    ]);
  });

  it("show a table's controls only on touch in an editor that can be edited now, as 44 px targets with a ring", () => {
    expect(giving('.zre-table__bar', 'display: none;')).toEqual(['.zre__doc .zre-table__bar']);
    expect(giving('.zre-table__bar[hidden]', 'display: none;')).toEqual([
      `.zre--touch ${EDITABLE} .zre-table__bar[hidden]`,
    ]);
    expect(giving('.zre-table__bar', 'display: flex;')).toEqual([`.zre--touch ${EDITABLE} .zre-table__bar`]);
    for (const control of ['.zre-table__add-row', '.zre-table__add-column', '.zre-table__handle']) {
      for (const size of ['min-width: 44px;', 'min-height: 44px;']) {
        expect(giving(control, size)).toEqual([`.zre--touch ${EDITABLE} ${control}`]);
      }
      expect(giving(`${control}:focus-visible`, 'outline: 2px solid')).toEqual([
        `.zre--touch ${EDITABLE} ${control}:focus-visible`,
      ]);
    }
  });

  // All three on the bar under the table: it fills the width, and room kept
  // beside it would make a table that fits a phone scroll sideways. Where
  // they do not fit on one line (320 px, in English), the bar wraps.
  it('take no room beside a table for its controls, and wrap them on a narrow phone', () => {
    const table = /\.zre-table(?:__[\w-]+|--[\w-]+)?(?![\w-])/;
    const beside = all.filter(
      (rule) =>
        rule.selectors.some((selector) => table.test(selector)) && /padding-inline|position: absolute/.test(rule.body),
    );
    expect(beside).toEqual([]);
    expect(giving('.zre-table__bar', 'flex-wrap: wrap;')).toEqual([`.zre--touch ${EDITABLE} .zre-table__bar`]);
  });

  it("mark the table sheet's cell with a ring, and its row and column with a tint, and give the sheet's actions 44 px and a ring", () => {
    expect(giving('.zre-cell--target', 'inset 0 0 0 2px var(--ze-accent')).toEqual(['.zre__doc .zre-cell--target']);
    for (const band of ['.zre-cell--row', '.zre-cell--column']) {
      expect(giving(band, 'box-shadow: inset 0 0 0 100vmax')).toEqual([`.zre__doc ${band}`]);
    }
    expect(giving('.zre-table-sheet__action', 'min-height: 44px;')).toEqual(['.zre-table-sheet__action']);
    expect(giving('.zre-table-sheet__action:focus-visible', 'outline: 2px solid')).toEqual([
      '.zre-table-sheet__action:focus-visible',
    ]);
    // An action that is on is tinted, not ringed: a ring reads as focus.
    expect(giving('.zre-table-sheet__action[aria-pressed=true]', 'background: var(--ze-accent-soft')).toEqual([
      '.zre-table-sheet__action[aria-pressed=true]',
    ]);
    expect(giving('.zre-table-sheet__action[aria-pressed=true]', 'box-shadow')).toEqual([]);
  });

  // After a delete from them, the notice offers Undo: on a phone in a bar at
  // the bottom of the screen, which must clear the dock with the keyboard up
  // or down, and with no dock what the host keeps there.
  it('offer Undo after a delete with a 44 px target and a ring for keyboard focus', () => {
    expect(giving('.zre-undo', 'min-width: 44px;')).toEqual(['.zre-undo']);
    expect(giving('.zre-undo', 'min-height: 44px;')).toEqual(['.zre-undo']);
    expect(giving('.zre-undo:focus-visible', 'outline: 2px solid')).toEqual(['.zre-undo:focus-visible']);
  });

  // On a phone the bar shows the notice and Undo; their row under the editor
  // stays in the page for a screen reader and Tab, and shows once focus is in it.
  it('keep the notice and Undo under the editor out of sight while the bar shows them, until focus comes in', () => {
    expect(giving('.zre__notices--twinned:not(:focus-within)', 'clip-path: inset(50%);')).toEqual([
      '.zre__notices--twinned:not(:focus-within)',
    ]);
    // Out of sight only: hidden or undisplayed, a screen reader and Tab would lose it.
    const hiding = all.filter(
      (rule) =>
        rule.selectors.some((selector) => selector.includes('.zre__notice')) &&
        /display: none|visibility: hidden/.test(rule.body),
    );
    expect(hiding).toEqual([]);
  });

  it('lift the bar holding Undo with the keyboard, over the dock, and over the home indicator with the keyboard down', () => {
    expect(giving('.zre-undo-bar', 'transform: translate3d(0, calc(-1 * var(--kb-inset, 0px)), 0);')).toEqual([
      '.zre-undo-bar',
    ]);
    expect(giving('.zre-undo-bar[data-dock]', 'bottom: calc(var(--zre-dock-cover, 0px) + 8px);')).toEqual([
      '.zre-undo-bar[data-dock]',
    ]);
    expect(
      giving(
        '.zre-undo-bar[data-dock][data-keyboard=closed]',
        'bottom: calc(var(--zre-dock-cover, 0px) + 8px + var(--ze-safe-area-bottom, env(safe-area-inset-bottom, 0px)));',
      ),
    ).toEqual(['.zre-undo-bar[data-dock][data-keyboard=closed]']);
  });

  it("stand the bar with no dock on the host's bottom inset or the home indicator, whichever is higher, under its overlays", () => {
    expect(
      giving(
        '.zre-undo-bar',
        'bottom: calc(max(var(--ze-page-inset-bottom, 0px), var(--ze-safe-area-bottom, env(safe-area-inset-bottom, 0px))) + 8px);',
      ),
    ).toEqual(['.zre-undo-bar']);
    // A keyboard opened by another field lifts it: clear of what the host
    // keeps above the keyboard, not of what the keyboard covers.
    expect(
      giving(
        '.zre-undo-bar[data-keyboard=open]',
        'bottom: calc(max(var(--ze-page-inset-bottom, 0px) - var(--kb-inset, 0px), 0px) + 8px);',
      ),
    ).toEqual(['.zre-undo-bar[data-keyboard=open]']);
    // --ze-z-drawer (the host's drawer layer): over the bottom nav and the
    // floating buttons (1060-1061), under the overlays and dialogs
    // (1063-1064) and the editor's sheets.
    expect(giving('.zre-undo-bar', 'z-index: var(--ze-z-drawer, 1062);')).toEqual(['.zre-undo-bar']);
  });
});
