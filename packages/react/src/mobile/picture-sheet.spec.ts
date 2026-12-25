import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { OpenPicture } from '../editor/open-picture.js';
import { type PictureEdit, UNTOUCHED } from '../editor/picture-edit.js';

import { PictureSheet } from './picture-sheet.js';

/** A picture's loading and saving, which take a browser (open-picture.ts, apps/e2e): what the sheet asks of them. */
const stored = vi.hoisted(() => ({
  open: null as unknown as (src: string, signal: AbortSignal) => Promise<unknown>,
  save: null as unknown as (picture: unknown, edit: unknown, policy: unknown) => Promise<File>,
}));
vi.mock('../editor/open-picture.js', () => ({
  openPicture: (src: string, signal: AbortSignal) => stored.open(src, signal),
  savePicture: (picture: unknown, edit: unknown, policy: unknown) => stored.save(picture, edit, policy),
}));

const FILE = new File(['new'], 'picture.png', { type: 'image/png' });
const picture = (type = 'image/png'): OpenPicture => ({
  image: new Image(),
  width: 400,
  height: 200,
  type,
  close: vi.fn(),
});

describe('the sheet that crops and draws', () => {
  let root: Root;
  let onSave: ReturnType<typeof vi.fn<(file: File) => void>>;
  let onClose: ReturnType<typeof vi.fn<() => void>>;

  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const button = (name: string) =>
    [...sheet().querySelectorAll('button')].find(
      (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
    )!;
  const says = () => sheet().querySelector('[role="status"]')!.textContent;
  const asks = () => sheet().querySelector('[role="alertdialog"]');
  const press = (name: string) => act(async () => button(name).click());
  const key = (target: Element, name: string, shiftKey = false) =>
    act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }));
    });
  const frame = () => sheet().querySelector<HTMLElement>('.zre-picture__frame')!;
  const mount = (policy?: { maxEdge: number }) =>
    act(async () =>
      root.render(
        createElement(PictureSheet, {
          src: 'https://cdn.example.com/a.png',
          policy,
          fullScreen: false,
          container: document.body,
          onSave,
          onClose,
          translate: (_key, defaultValue) => defaultValue,
        }),
      ),
    );

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // Laid out: jsdom gives nothing a size.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(448);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(348);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    onSave = vi.fn<(file: File) => void>();
    onClose = vi.fn<() => void>();
    stored.open = () => Promise.resolve(picture());
    stored.save = () => Promise.resolve(FILE);
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens a picture as large as there is room for, and saves nothing before something is done', async () => {
    const opened = picture();
    stored.open = () => Promise.resolve(opened);
    await mount();
    const { width, height } = sheet().querySelector<HTMLElement>('.zre-picture__sheet')!.style;
    expect([width, height]).toEqual(['400px', '200px']);
    expect(says()).toBe('');
    await press('Save');
    expect(onSave).not.toHaveBeenCalled();

    await key(sheet(), 'Escape');
    expect(onClose).toHaveBeenCalledOnce();
    await act(async () => root.unmount());
    expect(opened.close).toHaveBeenCalledOnce();
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });

  it('crops by the arrow keys: with Shift its size, alone its place, each a step to take back', async () => {
    const saved = vi.fn(() => Promise.resolve(FILE));
    stored.save = saved;
    await mount({ maxEdge: 1000 });
    await key(frame(), 'ArrowLeft', true);
    await key(frame(), 'ArrowUp', true);
    await key(frame(), 'ArrowRight');
    await key(frame(), 'ArrowRight');
    await press('Undo');
    await press('Save');

    expect(saved).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ width: 400 }),
      expect.objectContaining({ turns: 0, strokes: [] }),
      { maxEdge: 1000 },
    );
    const { left, right, bottom } = (saved.mock.calls as unknown as [unknown, PictureEdit][])[0]![1].frame;
    expect([left, right, bottom].map((side) => Math.round(side * 100))).toEqual([2, 100, 98]);
    expect(onSave).toHaveBeenCalledExactlyOnceWith(FILE);
  });

  it('keeps all of a press that is over before any of it was drawn', async () => {
    const saved = vi.fn(() => Promise.resolve(FILE));
    stored.save = saved;
    HTMLElement.prototype.setPointerCapture = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 200));
    await mount();
    /** Down, along these places and up again, as fast as events come: a press is drawn at once, a move a moment later. */
    const drag = async (target: Element, ...places: [number, number][]) => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
      const [first = [0, 0], last = [0, 0]] = [places[0], places.at(-1)];
      for (const [type, [clientX, clientY]] of [
        ['pointerdown', first],
        ...places.slice(1).map((place) => ['pointermove', place] as const),
        ['pointerup', last],
      ] as const) {
        const at = { bubbles: true, cancelable: true, button: 0, clientX, clientY };
        target.dispatchEvent(Object.assign(new MouseEvent(type, at), { pointerId: 1 }));
        await Promise.resolve();
      }
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    };
    await drag(sheet().querySelector('[data-sides="1,1"]')!, [400, 200], [300, 150], [200, 100]);
    await press('Pen');
    await drag(sheet().querySelector('.zre-picture__canvas')!, [40, 100], [200, 100], [360, 100]);
    await press('Save');

    const { frame: kept, strokes } = (saved.mock.calls as unknown as [unknown, PictureEdit][])[0]![1];
    expect(kept).toEqual({ left: 0, top: 0, right: 0.5, bottom: 0.5 });
    expect(strokes.map(({ points }) => points.length)).toEqual([3]);
  });

  it('asks before it throws away what was done, and goes on where that was a slip', async () => {
    await mount();
    await press('Turn left');
    await press('Close');
    expect(asks()?.textContent).toContain('Discard what you changed?');
    expect(onClose).not.toHaveBeenCalled();
    await press('Keep editing');
    expect(asks()).toBeNull();

    // Taken back, there is nothing to ask about.
    await press('Undo');
    await press('Close');
    expect(onClose).toHaveBeenCalledOnce();
    await press('Turn left');
    await key(sheet(), 'Escape');
    expect(onClose).toHaveBeenCalledOnce();
    await press('Discard');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps what was done where it cannot be saved, says so, and saves it once at the next press', async () => {
    const edits: unknown[] = [];
    let fail: (reason: Error) => void = () => undefined;
    stored.save = (_picture, edit) => {
      edits.push(edit);
      return new Promise((_, reject) => (fail = reject));
    };
    await mount();
    await press('Turn left');
    await press('Save');
    expect(says()).toBe('Saving…');
    // Pressed again meanwhile: once is enough.
    await press('Save');
    expect(edits).toHaveLength(1);
    await act(async () => fail(new Error('no room')));
    expect(says()).toBe("Couldn't save the picture. Try again.");
    expect(onSave).not.toHaveBeenCalled();

    stored.save = (_picture, edit) => {
      edits.push(edit);
      return Promise.resolve(FILE);
    };
    await press('Save');
    expect(edits[1]).toEqual({ ...UNTOUCHED, turns: 1 });
    expect(onSave).toHaveBeenCalledExactlyOnceWith(FILE);
  });

  it('says that it cannot open a picture, and that a moving one will stand still', async () => {
    stored.open = () => Promise.reject(new TypeError('Failed to fetch'));
    await mount();
    expect(says()).toBe("Couldn't open this picture to edit it. Check your connection and try again.");
    expect(frame()).toBeNull();
    await press('Turn left');
    await press('Close');
    expect(onClose).toHaveBeenCalledOnce();

    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    stored.open = () => Promise.resolve(picture('image/gif'));
    await mount();
    expect(says()).toBe("A moving picture stands still once it's edited.");
  });

  it('lets go of a picture that comes once the sheet is closed', async () => {
    let bring: (opened: OpenPicture) => void = () => undefined;
    let asked: AbortSignal | undefined;
    stored.open = (_src, signal) => {
      asked = signal;
      return new Promise((resolve) => (bring = resolve as typeof bring));
    };
    await mount();
    expect(says()).toBe('Opening the picture…');
    await act(async () => root.unmount());
    expect(asked?.aborted).toBe(true);
    const late = picture();
    await act(async () => bring(late));
    expect(late.close).toHaveBeenCalled();
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
});
