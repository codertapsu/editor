import type { Mock } from 'vitest';

import type { ImageViewer, ImageViewerOptions, ViewerImage } from './image-viewer.js';
import { openImageViewer } from './image-viewer.js';
import { VIETNAMESE_TEXTS } from './rich-content-texts.js';

const PICTURES: readonly ViewerImage[] = [
  { src: 'https://cdn.example.com/a.png', alt: 'Bình minh trên núi' },
  { src: 'https://cdn.example.com/b.png', alt: '' },
  { src: '/samples/c.png', alt: 'Hồ nước' },
];

/** jsdom lays nothing out: the stage and the picture shown get these sizes, the stage at the page's corner. */
const STAGE = { width: 400, height: 300 };

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const part = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(`.zdoc-viewer ${selector}`) as T;
const button = (modifier: string) => part<HTMLButtonElement>(`.zdoc-viewer__button--${modifier}`);
const picture = () => part<HTMLImageElement>('.zdoc-viewer__image');
const shown = () => ({
  count: part('.zdoc-viewer__count').textContent,
  src: picture().getAttribute('src'),
  alt: picture().alt,
});
/**
 * Where the picture is drawn, read back from its transform: its offset from
 * the centre and its zoom, to three places (jsdom writes a transform back
 * shortened and rounded).
 */
const placed = () => {
  const transform = picture().style.transform;
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const [x = 0, y = 0] = /translate\(([^)]*)\)/.exec(transform)?.[1].split(',').map(parseFloat) ?? [];
  return { x: round(x), y: round(y), zoom: round(Number(/scale\(([^)]*)\)/.exec(transform)?.[1] ?? 1)) };
};
const at = (x: number, y: number, zoom: number) => ({ x, y, zoom });
const FIT = at(0, 0, 1);

/** Gives the stage and the picture shown a size (jsdom has none): the picture fits the stage exactly. */
function layout(): void {
  const stage = part('.zdoc-viewer__stage');
  Object.defineProperty(stage, 'clientWidth', { value: STAGE.width, configurable: true });
  Object.defineProperty(stage, 'clientHeight', { value: STAGE.height, configurable: true });
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, ...STAGE }) as DOMRect;
  Object.defineProperty(picture(), 'offsetWidth', { value: STAGE.width, configurable: true });
  Object.defineProperty(picture(), 'offsetHeight', { value: STAGE.height, configurable: true });
}

const key = (target: EventTarget, name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

/** A pointer on the stage: a mouse unless it says otherwise. */
const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}) =>
  part('.zdoc-viewer__stage').dispatchEvent(
    new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, bubbles: true, ...init }),
  );
/** A finger's drag from one point to another, as a browser reports it. */
const drag = (from: [number, number], to: [number, number], init: PointerEventInit = { pointerType: 'touch' }) => {
  pointer('pointerdown', ...from, init);
  pointer('pointermove', ...to, init);
  pointer('pointerup', ...to, init);
};
const tap = (x: number, y: number) => drag([x, y], [x, y]);

/** The next popstate: jsdom traverses the history a task later, as a browser does. */
const popped = () =>
  new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
/** Lets a popstate already queued land, and what it starts run. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

describe('openImageViewer', () => {
  const view = window as unknown as { matchMedia?: unknown };
  const opened: ImageViewer[] = [];
  let opener: HTMLButtonElement;
  let onClose: Mock<() => void>;

  const open = (index = 0, options: Partial<ImageViewerOptions> = {}, images = PICTURES) => {
    const viewer = openImageViewer(images, index, {
      texts: VIETNAMESE_TEXTS,
      history: false,
      opener,
      onClose,
      ...options,
    });
    opened.push(viewer);
    return viewer;
  };

  beforeEach(() => {
    opener = document.body.appendChild(document.createElement('button'));
    opener.textContent = 'Ảnh';
    opener.focus();
    onClose = vi.fn<() => void>();
  });

  afterEach(() => {
    opened.splice(0).forEach((viewer) => viewer.close());
    document.body.replaceChildren();
    document.documentElement.removeAttribute('style');
    document.body.removeAttribute('style');
    delete view.matchMedia;
  });

  it('opens a modal dialog over the page, named for the picture shown, with focus on Close', () => {
    open(0);
    const root = dialog() as HTMLElement;

    expect(root.parentElement).toBe(document.body);
    expect([root.className, root.getAttribute('aria-modal')]).toEqual(['zdoc-viewer zdoc-viewer--animate', 'true']);
    expect(document.getElementById(root.getAttribute('aria-labelledby') ?? '')).toBe(part('.zdoc-viewer__count'));
    // The count shows; what a screen reader hears as the picture turns is a line of its own.
    expect(part('.zdoc-viewer__count').hasAttribute('aria-live')).toBe(false);
    expect(shown()).toEqual({ count: 'Ảnh 1 trên 3', src: 'https://cdn.example.com/a.png', alt: 'Bình minh trên núi' });
    expect(document.activeElement).toBe(button('close'));
    // Each button named, of type button, its icon hidden from a screen reader.
    expect(
      Array.from(root.querySelectorAll('button'), (control) => [
        control.getAttribute('aria-label'),
        control.type,
        control.querySelector('[aria-hidden="true"]')?.className,
      ]),
    ).toEqual([
      ['Đóng', 'button', 'zdoc-icon zdoc-icon--close'],
      ['Ảnh trước', 'button', 'zdoc-icon zdoc-icon--chevron-left'],
      ['Ảnh sau', 'button', 'zdoc-icon zdoc-icon--chevron-right'],
      ['Thu nhỏ', 'button', 'zdoc-icon zdoc-icon--remove'],
      ['Đặt lại thu phóng', 'button', 'zdoc-icon zdoc-icon--fit-screen'],
      ['Phóng to', 'button', 'zdoc-icon zdoc-icon--add'],
    ]);
  });

  it("shows a description as its caption, which a screen reader hears as the dialog's description", () => {
    open(0);
    const caption = part('.zdoc-viewer__caption');

    expect([caption.textContent, caption.hidden, caption.getAttribute('aria-hidden')]).toEqual([
      'Bình minh trên núi',
      false,
      'true',
    ]);
    expect(document.getElementById(dialog()?.getAttribute('aria-describedby') ?? '')).toBe(caption);
    button('next').click();
    expect([shown().alt, caption.hidden]).toEqual(['', true]);
  });

  it("says each picture's count and description as it turns, the count alone without one", () => {
    open(0);
    const live = part('.zdoc-viewer__live');

    expect([live.getAttribute('aria-live'), live.textContent]).toEqual(['polite', 'Ảnh 1 trên 3: Bình minh trên núi']);
    button('next').click();
    expect(live.textContent).toBe('Ảnh 2 trên 3');
    button('next').click();
    expect(live.textContent).toBe('Ảnh 3 trên 3: Hồ nước');
    // The count the page shows stays the count alone.
    expect(shown().count).toBe('Ảnh 3 trên 3');
  });

  it('goes through the pictures in order with its buttons and the arrow keys, each end saying it does nothing', () => {
    open(1);
    const root = dialog() as HTMLElement;
    expect(shown().count).toBe('Ảnh 2 trên 3');

    button('next').click();
    expect(shown()).toEqual({ count: 'Ảnh 3 trên 3', src: '/samples/c.png', alt: 'Hồ nước' });
    expect([button('next').getAttribute('aria-disabled'), button('next').hasAttribute('disabled')]).toEqual([
      'true',
      false,
    ]);
    button('next').click();
    expect(shown().count).toBe('Ảnh 3 trên 3');

    expect(key(root, 'ArrowLeft').defaultPrevented).toBe(true);
    key(root, 'ArrowLeft');
    expect(shown().count).toBe('Ảnh 1 trên 3');
    expect(button('previous').getAttribute('aria-disabled')).toBe('true');
    key(root, 'ArrowRight');
    expect(shown().count).toBe('Ảnh 2 trên 3');
    button('previous').click();
    expect(shown().count).toBe('Ảnh 1 trên 3');
  });

  it('turns with a swipe left or right while not zoomed, and springs back from a short one or past an end', () => {
    open(0);
    layout();

    drag([300, 150], [100, 160]);
    expect(shown().count).toBe('Ảnh 2 trên 3');
    layout();
    drag([100, 150], [300, 150]);
    expect(shown().count).toBe('Ảnh 1 trên 3');

    // Not far enough: back into place.
    layout();
    pointer('pointerdown', 300, 150, { pointerType: 'touch' });
    pointer('pointermove', 270, 150, { pointerType: 'touch' });
    expect(placed()).toEqual(at(-30, 0, 1));
    pointer('pointerup', 270, 150, { pointerType: 'touch' });
    expect([shown().count, picture().style.transform]).toEqual(['Ảnh 1 trên 3', '']);
    // No picture before the first.
    drag([100, 150], [300, 150]);
    expect([shown().count, picture().style.transform]).toEqual(['Ảnh 1 trên 3', '']);
  });

  it('zooms with its buttons and the + − 0 keys, from the fit to 5×, each limit saying it does nothing', () => {
    open(0);
    const root = dialog() as HTMLElement;
    const disabled = () => ['zoom-out', 'fit', 'zoom-in'].map((name) => button(name).getAttribute('aria-disabled'));

    expect([placed(), ...disabled()]).toEqual([FIT, 'true', 'true', 'false']);
    button('zoom-in').click();
    expect([placed(), ...disabled()]).toEqual([at(0, 0, 1.5), 'false', 'false', 'false']);
    expect(root.classList.contains('zdoc-viewer--zoomed')).toBe(true);
    key(root, '+');
    key(root, '=');
    expect(placed()).toEqual(at(0, 0, 3.375));
    key(root, '+');
    expect([placed(), ...disabled()]).toEqual([at(0, 0, 5), 'false', 'false', 'true']);
    key(root, '-');
    button('zoom-out').click();
    expect(placed()).toEqual(at(0, 0, 2.222));
    expect(key(root, '0').defaultPrevented).toBe(true);
    expect([picture().style.transform, ...disabled()]).toEqual(['', 'true', 'true', 'false']);
    expect(root.classList.contains('zdoc-viewer--zoomed')).toBe(false);
    button('zoom-in').click();
    button('fit').click();
    expect(placed()).toEqual(FIT);
  });

  it("leaves the browser's own shortcuts alone: Ctrl and + zooms the page, not the picture", () => {
    open(0);

    const event = key(dialog() as HTMLElement, '+', { ctrlKey: true });

    expect([event.defaultPrevented, placed()]).toEqual([false, FIT]);
  });

  it('zooms with Ctrl or ⌘ and the wheel, about the pointer, and never scrolls the page', () => {
    open(0);
    layout();
    const wheel = (init: WheelEventInit) => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 200, clientY: 150, ...init });
      picture().dispatchEvent(event);
      return event;
    };

    expect(wheel({ deltaY: 120 }).defaultPrevented).toBe(true);
    expect(placed()).toEqual(FIT);
    expect(wheel({ deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true);
    // A notch zooms by a quarter of e at most: e^0.25.
    expect(placed()).toEqual(at(0, 0, 1.284));
    wheel({ deltaY: -100, metaKey: true });
    expect(placed()).toEqual(at(0, 0, 1.649));
    // Zoomed, the wheel alone pans.
    wheel({ deltaX: 30, deltaY: 10 });
    expect(placed()).toEqual(at(-30, -10, 1.649));
  });

  it('lets the wheel scroll a caption too long to show whole, and nothing else under the viewer', () => {
    open(0);
    layout();
    const caption = part('.zdoc-viewer__caption');
    const wheel = (init: WheelEventInit = {}) => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 40, ...init });
      caption.dispatchEvent(event);
      return event;
    };

    // Shown whole, it has nothing to scroll: the wheel moves nothing.
    expect(wheel().defaultPrevented).toBe(true);
    Object.defineProperties(caption, {
      scrollHeight: { value: 400, configurable: true },
      clientHeight: { value: 120, configurable: true },
    });
    expect(wheel().defaultPrevented).toBe(false);
    expect(placed()).toEqual(FIT);
    // Ctrl or ⌘ with the wheel still zooms the picture, wherever it turns.
    expect(wheel({ ctrlKey: true, deltaY: -100 }).defaultPrevented).toBe(true);
    expect(placed()).not.toEqual(FIT);
  });

  it('toggles 2.5× about the point double-clicked, but not on the double click that opened it', () => {
    open(0);
    layout();
    const doubleClick = (x: number, y: number) =>
      part('.zdoc-viewer__stage').dispatchEvent(new MouseEvent('dblclick', { clientX: x, clientY: y, bubbles: true }));

    // Its first click was on the page's picture.
    pointer('pointerdown', 300, 150);
    pointer('pointerup', 300, 150);
    doubleClick(300, 150);
    expect(placed()).toEqual(FIT);

    pointer('pointerdown', 300, 150);
    pointer('pointerup', 300, 150);
    pointer('pointerdown', 300, 150);
    pointer('pointerup', 300, 150);
    doubleClick(300, 150);
    // The point clicked, 100 px right of the centre, stays where it was: 100 − 2.5 × 100.
    expect(placed()).toEqual(at(-150, 0, 2.5));
    doubleClick(300, 150);
    expect(placed()).toEqual(FIT);
  });

  it('toggles 2.5× with a double tap, and a tap alone does nothing', () => {
    open(0);
    layout();

    tap(200, 150);
    expect(placed()).toEqual(FIT);
    // About the second tap, 4 px right of the centre and 2 px down.
    tap(204, 152);
    expect(placed()).toEqual(at(-6, -3, 2.5));
    // The double click a browser may send after a double tap is not a second toggle.
    part('.zdoc-viewer__stage').dispatchEvent(
      new MouseEvent('dblclick', { clientX: 200, clientY: 150, bubbles: true }),
    );
    expect(placed()).toEqual(at(-6, -3, 2.5));
    tap(200, 150);
    tap(200, 150);
    expect(placed()).toEqual(FIT);
  });

  it('follows a pinch about its midpoint, within 1× and 5×', () => {
    open(0);
    layout();
    const finger = (type: string, pointerId: number, x: number) =>
      pointer(type, x, 150, { pointerId, pointerType: 'touch' });

    finger('pointerdown', 1, 150);
    finger('pointerdown', 2, 250);
    finger('pointermove', 2, 350);
    // Twice as far apart, their midpoint 50 px right of the centre.
    expect(placed()).toEqual(at(50, 0, 2));
    finger('pointermove', 2, 1150);
    expect(placed().zoom).toBe(5);
    finger('pointerup', 2, 1150);
    finger('pointerup', 1, 150);
    expect(placed().zoom).toBe(5);
    expect(shown().count).toBe('Ảnh 1 trên 3');
  });

  it('pans a zoomed picture by a drag and the arrow keys, never past its edges, and turns no picture', () => {
    open(0);
    layout();
    const root = dialog() as HTMLElement;
    button('zoom-in').click();

    drag([200, 150], [250, 170], { pointerType: 'mouse' });
    expect(placed()).toEqual(at(50, 20, 1.5));
    // Half the overflow either way at most: (1.5 × 400 − 400) / 2 across, (1.5 × 300 − 300) / 2 down.
    drag([200, 150], [900, 900], { pointerType: 'mouse' });
    expect(placed()).toEqual(at(100, 75, 1.5));
    key(root, 'ArrowRight');
    expect(placed()).toEqual(at(60, 75, 1.5));
    key(root, 'ArrowUp');
    expect(placed()).toEqual(at(60, 75, 1.5));
    key(root, 'ArrowDown');
    expect([placed(), shown().count]).toEqual([at(60, 45, 1.5), 'Ảnh 1 trên 3']);
  });

  it('closes with Escape, with Close, with a swipe down or from its handle, each time once', () => {
    const closes: (() => void)[] = [
      () => key(dialog() as HTMLElement, 'Escape'),
      () => button('close').click(),
      () => {
        layout();
        drag([200, 50], [205, 200]);
      },
      () => opened[opened.length - 1].close(),
    ];
    for (const close of closes) {
      onClose = vi.fn<() => void>();
      open(0);
      close();
      expect([dialog(), onClose.mock.calls.length]).toEqual([null, 1]);
      opened[opened.length - 1].close();
      expect(onClose).toHaveBeenCalledTimes(1);
    }
  });

  it('swallows the keyup of the Escape that closed it, and only that one', () => {
    open(0);
    const heard = vi.fn();
    document.addEventListener('keyup', heard);

    key(dialog() as HTMLElement, 'Escape');
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));

    expect(heard).toHaveBeenCalledTimes(1);
    document.removeEventListener('keyup', heard);
  });

  it('gives focus back to the picture that opened it, and the page its scroll', () => {
    document.body.style.overflow = 'auto';
    open(0);
    expect([document.documentElement.style.overflow, document.body.style.overflow]).toEqual(['hidden', 'hidden']);

    key(dialog() as HTMLElement, 'Escape');

    expect(document.activeElement).toBe(opener);
    expect([document.documentElement.style.overflow, document.body.style.overflow]).toEqual(['', 'auto']);
  });

  it('leaves nothing selected under it, where a phone would draw it over the picture', () => {
    const text = document.body.appendChild(document.createElement('p'));
    text.textContent = 'Words of the page';
    document.getSelection()?.selectAllChildren(text);
    expect(String(document.getSelection())).toBe('Words of the page');
    // jsdom takes the selection along with the focus; a browser leaves it.
    const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => undefined);

    open(0);

    expect(String(document.getSelection())).toBe('');
    focus.mockRestore();
  });

  it('keeps focus inside: Tab goes round its buttons, and focus moved out comes back', () => {
    open(0);
    const outside = document.body.appendChild(document.createElement('button'));

    button('zoom-in').focus();
    expect(key(button('zoom-in'), 'Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(button('close'));
    expect(key(button('close'), 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(button('zoom-in'));
    // Between the two ends the browser moves it.
    button('next').focus();
    expect(key(button('next'), 'Tab').defaultPrevented).toBe(false);

    outside.focus();
    expect(document.activeElement).toBe(button('close'));
  });

  it('neither fades nor glides under prefers-reduced-motion', () => {
    view.matchMedia = (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' });

    open(0);

    expect(dialog()?.className).toBe('zdoc-viewer');
  });

  it('checks each source again: an unsafe one is left out, and with none left nothing opens', () => {
    const viewer = open(0, {}, [
      { src: 'javascript:alert(1)', alt: 'x' },
      { src: 'https://cdn.example.com/a.png', alt: null },
      { src: 'data:image/png;base64,AAAA' },
    ]);
    expect([shown().count, shown().src, shown().alt]).toEqual(['Ảnh 1 trên 1', 'https://cdn.example.com/a.png', '']);
    // One picture: nothing to go to.
    expect([button('previous'), button('next')]).toEqual([null, null]);
    viewer.close();

    const none = open(0, {}, [{ src: 'javascript:alert(1)' }, { src: 'blob:https://example.com/x' }]);
    expect(dialog()).toBeNull();
    none.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens one at a time: a second closes the first', () => {
    const first = vi.fn<() => void>();
    open(0, { onClose: first });
    open(2);

    expect(document.querySelectorAll('.zdoc-viewer')).toHaveLength(1);
    expect([first.mock.calls.length, shown().count]).toEqual([1, 'Ảnh 3 trên 3']);
  });

  it('opens inside the native dialog its opener is in, where the page around it is inert', () => {
    const modal = document.body.appendChild(document.createElement('dialog'));
    modal.setAttribute('open', '');
    modal.append(opener);

    open(0);

    expect(dialog()?.parentElement).toBe(modal);
  });

  describe("and the browser's history", () => {
    afterEach(async () => {
      await settled();
    });

    it("closes on Back, its entry gone, keeping the page's own state in that entry meanwhile", async () => {
      history.replaceState({ route: 'doc' }, '');
      const length = history.length;
      open(0, { history: true });
      expect(history.length).toBe(length + 1);
      expect(history.state).toMatchObject({ route: 'doc' });

      const back = popped();
      history.back();
      await back;

      expect([dialog(), onClose.mock.calls.length, document.activeElement]).toEqual([null, 1, opener]);
      expect(history.state).toEqual({ route: 'doc' });
    });

    it('takes its entry back when closed another way, and never more than its own', async () => {
      history.replaceState({ route: 'doc' }, '');
      open(0, { history: true });
      const back = popped();
      key(dialog() as HTMLElement, 'Escape');
      await back;
      expect(history.state).toEqual({ route: 'doc' });

      // The page moved on while it was open: closing leaves the page's entry alone.
      open(0, { history: true });
      // Its entry goes on once the first one's Back has landed: the page moves on from there.
      await vi.waitFor(() => expect(history.state).toHaveProperty('zdocImageViewer'));
      history.pushState({ route: 'other' }, '');
      button('close').click();
      await settled();
      expect([dialog(), history.state]).toEqual([null, { route: 'other' }]);
    });

    it('waits, opened as another closes, for the closing one to take its entry back', async () => {
      history.replaceState({ route: 'doc' }, '');
      open(0, { history: true });
      button('close').click();
      open(2, { history: true });

      await settled();

      expect(shown().count).toBe('Ảnh 3 trên 3');
      expect(history.state).toMatchObject({ route: 'doc' });
      expect(history.state).not.toEqual({ route: 'doc' });
      const back = popped();
      history.back();
      await back;
      expect(dialog()).toBeNull();
    });

    it('adds no entry when asked not to', () => {
      const length = history.length;

      open(0, { history: false });

      expect(history.length).toBe(length);
    });
  });
});
