/**
 * The keyboard follower reads `window.visualViewport`, which jsdom lacks: each
 * test installs a stub and loads the module fresh, since it keeps its baseline
 * and listeners at module level, as the app does for the one keyboard.
 */

import type { MockInstance } from 'vitest';

type KeyboardModule = typeof import('./keyboard.js');

class ViewportStub extends EventTarget {
  public height: number;
  public offsetTop = 0;

  public constructor(height: number) {
    super();
    this.height = height;
  }
}

async function setup(innerHeight = 800): Promise<{ viewport: ViewportStub; keyboard: KeyboardModule }> {
  const viewport = new ViewportStub(innerHeight);
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: innerHeight });
  vi.resetModules();
  const keyboard: KeyboardModule = await import('./keyboard.js');

  return { viewport, keyboard };
}

describe('keyboard follower', () => {
  afterEach(() => {
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
  });

  it('lifts a follower by what the keyboard covers, unrounded, in the viewport event itself', async () => {
    const { viewport, keyboard } = await setup();
    const bar = document.createElement('div');
    keyboard.followKeyboard(bar);
    expect(bar.dataset['keyboard']).toBe('closed');

    viewport.height = 800 - 291.5; // iOS: only the visual viewport shrinks
    viewport.dispatchEvent(new Event('resize'));

    // No frame, no React render in between.
    expect(bar.style.getPropertyValue('--kb-inset')).toBe('291.5px');
    expect(bar.dataset['keyboard']).toBe('open');
  });

  it('counts the visual viewport scrolled up by the keyboard', async () => {
    const { viewport, keyboard } = await setup();
    viewport.height = 450;
    viewport.offsetTop = 100;
    viewport.dispatchEvent(new Event('scroll'));

    expect(keyboard.keyboardState()).toMatchObject({ inset: 250, open: true });
  });

  it('sees a keyboard that shrinks the layout viewport instead (Android resizes-content)', async () => {
    const { viewport, keyboard } = await setup(800);
    const states: boolean[] = [];
    keyboard.onKeyboardChange((state) => states.push(state.open));

    // The page itself gets shorter; nothing is left to lift.
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 480 });
    viewport.height = 480;
    window.dispatchEvent(new Event('resize'));

    expect(keyboard.keyboardState()).toMatchObject({ inset: 0, open: true });
    expect(states).toEqual([false, true]);
  });

  it('ignores browser bars moving: less than a keyboard is not a keyboard', async () => {
    const { viewport, keyboard } = await setup();
    viewport.height = 800 - 56;
    viewport.dispatchEvent(new Event('resize'));

    expect(keyboard.keyboardState()).toMatchObject({ inset: 56, open: false });
  });

  it('stops moving a follower once it is released', async () => {
    const { viewport, keyboard } = await setup();
    const bar = document.createElement('div');
    const release = keyboard.followKeyboard(bar);
    release?.();

    viewport.height = 400;
    viewport.dispatchEvent(new Event('resize'));

    expect(bar.dataset['keyboard']).toBe('closed');
  });

  it('listens to the page only while something follows the keyboard', async () => {
    const { viewport, keyboard } = await setup();
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const viewportRemoved = vi.spyOn(viewport, 'removeEventListener');
    const types = (spy: MockInstance) => spy.mock.calls.map(([type]) => type as string);

    const stopFirst = keyboard.onKeyboardChange(() => undefined);
    const stopSecond = keyboard.onKeyboardChange(() => undefined);
    expect(types(added).filter((type) => type === 'focusin')).toHaveLength(1);

    stopFirst();
    expect(types(removed)).not.toContain('focusin');

    stopSecond();
    expect(types(removed)).toEqual(expect.arrayContaining(['focusin', 'focusout']));
    expect(types(viewportRemoved)).toEqual(expect.arrayContaining(['resize', 'scroll']));

    added.mockRestore();
    removed.mockRestore();
  });

  it('starts over when followed again: a page that got shorter meanwhile is no keyboard', async () => {
    const { viewport, keyboard } = await setup(800);
    keyboard.onKeyboardChange(() => undefined)();

    // Split screen, say, while no editor was on the page.
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
    viewport.height = 600;
    const states: boolean[] = [];
    keyboard.onKeyboardChange((state) => states.push(state.open));

    expect(states).toEqual([false]);
  });

  describe('a sheet that keeps the keyboard up (followVisibleViewport)', () => {
    /** A sheet whose box (its containing block's: the page, or a dialog's) is `top`–`bottom`. */
    const sheetIn = (top: number, bottom: number) => {
      const sheet = document.createElement('div');
      sheet.getBoundingClientRect = () => new DOMRect(0, top, 390, bottom - top);

      return sheet;
    };
    const placed = (sheet: HTMLElement) => ({
      room: sheet.style.getPropertyValue('--sheet-room'),
      end: sheet.style.getPropertyValue('--sheet-shift-end'),
      center: sheet.style.getPropertyValue('--sheet-shift-center'),
      keyboard: sheet.dataset['keyboard'],
    });

    it('moves nothing while the keyboard is down', async () => {
      const { keyboard } = await setup(800);
      const sheet = sheetIn(0, 800);
      keyboard.followVisibleViewport(sheet);

      expect(placed(sheet)).toEqual({ room: '784px', end: '0px', center: '0px', keyboard: 'closed' });
    });

    it('stands the panel on the keyboard, sized by what is visible: on the page', async () => {
      const { viewport, keyboard } = await setup(800);
      const sheet = sheetIn(0, 800);
      keyboard.followVisibleViewport(sheet);

      viewport.height = 500;
      viewport.dispatchEvent(new Event('resize'));

      expect(placed(sheet)).toEqual({ room: '484px', end: '-300px', center: '-150px', keyboard: 'open' });
    });

    it('in a bottom sheet shorter than the panel, partly behind the keyboard, goes by the visible area, not the box', async () => {
      // The feedback sheet: 320px tall at the bottom, a 300px keyboard over most of it.
      const { viewport, keyboard } = await setup(800);
      const sheet = sheetIn(480, 800);
      keyboard.followVisibleViewport(sheet);

      viewport.height = 500;
      viewport.dispatchEvent(new Event('resize'));

      // Room for the whole panel above the keyboard, reaching above the sheet;
      // what is left visible of the box is too little to centre in.
      expect(placed(sheet)).toEqual({ room: '484px', end: '-300px', center: '-390px', keyboard: 'open' });
    });

    it('centres a panel in what is visible of a centred dialog, and counts a panned viewport', async () => {
      const { viewport, keyboard } = await setup(800);
      const sheet = sheetIn(150, 650);
      keyboard.followVisibleViewport(sheet);

      viewport.height = 450;
      viewport.offsetTop = 50; // iOS scrolled the visual viewport to the field
      viewport.dispatchEvent(new Event('scroll'));

      // Visible: 50–500; of the dialog, 150–500 (centre 325, its own 400).
      expect(placed(sheet)).toEqual({ room: '434px', end: '-150px', center: '-75px', keyboard: 'open' });
    });
  });
});
