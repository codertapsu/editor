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
  public scale = 1;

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
      visible: sheet.style.getPropertyValue('--sheet-visible'),
      room: sheet.style.getPropertyValue('--sheet-room'),
      end: sheet.style.getPropertyValue('--sheet-shift-end'),
      center: sheet.style.getPropertyValue('--sheet-shift-center'),
      keyboard: sheet.dataset['keyboard'],
    });

    it('moves nothing while the keyboard is down', async () => {
      const { keyboard } = await setup(800);
      const sheet = sheetIn(0, 800);
      keyboard.followVisibleViewport(sheet);

      expect(placed(sheet)).toEqual({ visible: '800px', room: '784px', end: '0px', center: '0px', keyboard: 'closed' });
    });

    it('stands the panel on the keyboard, sized by what is visible: on the page', async () => {
      const { viewport, keyboard } = await setup(800);
      const sheet = sheetIn(0, 800);
      keyboard.followVisibleViewport(sheet);

      viewport.height = 500;
      viewport.dispatchEvent(new Event('resize'));

      expect(placed(sheet)).toEqual({
        visible: '500px',
        room: '484px',
        end: '-300px',
        center: '-150px',
        keyboard: 'open',
      });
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
      expect(placed(sheet)).toMatchObject({ room: '484px', end: '-300px', center: '-390px', keyboard: 'open' });
    });

    it('centres a panel in what is visible of a centred dialog, and counts a panned viewport', async () => {
      const { viewport, keyboard } = await setup(800);
      const sheet = sheetIn(150, 650);
      keyboard.followVisibleViewport(sheet);

      viewport.height = 450;
      viewport.offsetTop = 50; // iOS scrolled the visual viewport to the field
      viewport.dispatchEvent(new Event('scroll'));

      // Visible: 50–500; of the dialog, 150–500 (centre 325, its own 400).
      expect(placed(sheet)).toMatchObject({ room: '434px', end: '-150px', center: '-75px', keyboard: 'open' });
    });

    describe('as it gets shorter', () => {
      /** A sheet of 800px whose list ends where the keyboard begins, with a field at `top` that ends at `end`, its buttons 60px on. */
      const written = async (top: number, end: number, tag = 'input') => {
        const { viewport, keyboard } = await setup(800);
        const sheet = document.body.appendChild(document.createElement('div'));
        sheet.innerHTML = `<div class="list" style="overflow-y: auto"><form><${tag} tabindex="0"></${tag}><button></button></form></div>`;
        const [list, form, field] = ['.list', 'form', tag].map((each) => sheet.querySelector<HTMLElement>(each)!);
        const box = (from: number, to: number) => new DOMRect(0, from, 390, to - from);
        sheet.getBoundingClientRect = () => box(0, 800);
        list!.getBoundingClientRect = () => box(60, viewport.height);
        form!.getBoundingClientRect = () => box(top - 30 - list!.scrollTop, end + 60 - list!.scrollTop);
        field!.getBoundingClientRect = () => box(top - list!.scrollTop, end - list!.scrollTop);
        keyboard.followVisibleViewport(sheet);
        const cover = (height: number) => {
          viewport.height = 800 - height;
          viewport.dispatchEvent(new Event('resize'));
          return list!.scrollTop;
        };

        return { list: list!, field: field!, cover };
      };
      afterEach(() => document.body.replaceChildren());

      it('keeps what is written in, and its buttons, in sight', async () => {
        const { field, cover } = await written(600, 644);
        // Nobody writes yet: the list stays where it is.
        expect(cover(300)).toBe(0);
        cover(0);

        field.focus();
        // The buttons end at 704, the list now at 500.
        expect(cover(300)).toBe(204);
        // Down again, and nothing has to move.
        expect(cover(0)).toBe(204);
      });

      it('brings nobody back who scrolled away, as the keyboard goes', async () => {
        const { list, field, cover } = await written(600, 644);
        field.focus();
        cover(300);
        list.scrollTop = 0;

        // The field, let alone its buttons, is still behind the keyboard.
        expect(cover(200)).toBe(0);
      });

      it('shows the field rather than its buttons where there is no room for both', async () => {
        const { field, cover } = await written(600, 644);
        field.focus();

        // The list is 90px high: the field comes to its top.
        expect(cover(650)).toBe(540);
      });

      it('shows the end of one higher than the list, where its caret is', async () => {
        const { field, cover } = await written(100, 700, 'textarea');
        field.focus();

        expect(cover(300)).toBe(260);
      });

      it('leaves a field in sight, and what is no field, where they are', async () => {
        const near = await written(100, 144);
        near.field.focus();
        expect(near.cover(300)).toBe(0);
        document.body.replaceChildren();

        const picker = await written(100, 700, 'section');
        picker.field.focus();
        expect(document.activeElement).toBe(picker.field);
        expect(picker.cover(300)).toBe(0);
      });
    });
  });

  /**
   * What iOS 27.2 says and draws, read off a web view that fills an iPhone 14's screen (844px), its keyboard 328px high.
   * There a fixed bar's bottom is at `layout`, which getBoundingClientRect counts from the visible part.
   */
  describe('on an iPhone', () => {
    const layout = 844;
    let rects: MockInstance;
    let viewport: ViewportStub;
    let keyboard: KeyboardModule;

    const ruler = () => document.body.querySelector<HTMLElement>(':scope > div');
    const say = (inner: number, height: number, offsetTop: number, scale = 1) => {
      Object.assign(viewport, { height, offsetTop, scale });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: inner });
      viewport.dispatchEvent(new Event('scroll'));
    };

    beforeEach(async () => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue('iPhone');
      ({ viewport, keyboard } = await setup(layout));
      rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return this.style.position === 'fixed' ? new DOMRect(0, -viewport.offsetTop, 390, layout) : new DOMRect();
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      document.body.replaceChildren();
    });

    it.each([
      ['no keyboard', [844, 844, 0], 0, false],
      ['the keyboard up', [844, 516, 0], 328, true],
      ['the page scrolled by a finger', [844, 516, 160], 168, true],
      ['scrolled on: the bar stands on the keyboard by itself, which is still up', [844, 516, 328], 0, true],
      ['a short page near its end, where innerHeight is only what the page covers', [784, 516, 60], 268, true],
      ['at its end', [516, 516, 328], 0, true],
      ['the page zoomed into small text', [791, 484, 44, 844 / 791], 316, true],
      ['zoomed, the keyboard down again', [791, 791, 53, 844 / 791], 0, false],
      ['zoomed by fingers, which is no keyboard', [422, 422, 422, 2], 0, false],
    ] as const)('lifts a bar onto the keyboard, and knows it is up: %s', (_, facts, inset, open) => {
      keyboard.onKeyboardChange(() => undefined);
      say(facts[0], facts[1], facts[2], facts[3]);

      expect(keyboard.keyboardState()).toMatchObject({ inset, open, top: 0 });
    });

    it('sees a keyboard for which the app makes its web view shorter', () => {
      keyboard.onKeyboardChange(() => undefined);
      rects.mockImplementation(() => new DOMRect(0, 0, 390, 516));
      say(516, 516, 0);

      expect(keyboard.keyboardState()).toMatchObject({ inset: 0, open: true });
    });

    it('stands a sheet on the keyboard where the visible part has moved', () => {
      const sheet = document.createElement('div');
      sheet.getBoundingClientRect = () => new DOMRect(0, -viewport.offsetTop, 390, layout);
      keyboard.followVisibleViewport(sheet);
      say(791, 484, 44, 844 / 791);

      // Its bottom, 800px below the top of what is visible, moves up to where the keyboard begins.
      expect(sheet.style.getPropertyValue('--sheet-shift-end')).toBe('-316px');
    });

    it('measures by an element nobody sees or meets, there only while something follows the keyboard', () => {
      expect(ruler()).toBeNull();
      const release = keyboard.onKeyboardChange(() => undefined);

      expect(ruler()?.style.cssText).toBe('position: fixed; inset: 0px; visibility: hidden; pointer-events: none;');
      release();
      expect(ruler()).toBeNull();
    });
  });

  it('goes by innerHeight anywhere but on an iPhone, and puts nothing in the page', async () => {
    const { viewport, keyboard } = await setup(784);
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    keyboard.onKeyboardChange(() => undefined);
    viewport.height = 516;
    viewport.offsetTop = 60;
    viewport.dispatchEvent(new Event('scroll'));

    expect(keyboard.keyboardState()).toEqual({
      inset: 208,
      open: true,
      innerHeight: 784,
      height: 516,
      offsetTop: 60,
      top: 60,
    });
    expect(document.body.childElementCount).toBe(0);
    expect(rects).not.toHaveBeenCalled();
    rects.mockRestore();
  });
});
