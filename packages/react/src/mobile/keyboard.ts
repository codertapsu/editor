/**
 * Where the on-screen keyboard is, read from the viewport, outside React.
 *
 * iOS, and Chrome on Android by default, shrink only the VISUAL viewport for
 * the keyboard: a fixed bar must be lifted by the difference. Android WebViews
 * (and Chrome with `interactive-widget=resizes-content`) shrink the LAYOUT
 * viewport instead: a fixed bar needs no lift, and only the drop in
 * `innerHeight` shows that the keyboard is up.
 *
 * Followers are moved INSIDE the viewport event. Browsers fire it while drawing
 * the frame, so a docked bar moves in the same frame as the keyboard and the
 * page. A React state update lands a frame or more later, and that lag is the
 * gap a tester sees between bar and keyboard.
 *
 * Ported from editor-core's device bench, where it passed on Android Chrome
 * and in an in-app WebView. Here
 * it listens to the page only while something follows the keyboard: the
 * first subscriber attaches the listeners, the last one detaches them.
 */

export interface KeyboardState {
  /** CSS px the keyboard covers at the bottom of the layout viewport, unrounded */
  inset: number;
  open: boolean;
  innerHeight: number;
  /** the visual viewport: what is left above the keyboard */
  height: number;
  offsetTop: number;
}

// A keyboard is taller than this; smaller changes are browser bars moving.
const KEYBOARD_MIN_PX = 120;
// How long to keep re-measuring after a change, to catch an animation's end.
const SETTLE_MS = 500;

let baselineWidth = 0;
let baselineHeight = 0;

function measure(): KeyboardState {
  const viewport = window.visualViewport;
  const innerHeight = window.innerHeight;
  const height = viewport?.height ?? innerHeight;
  const offsetTop = viewport?.offsetTop ?? 0;

  // The tallest layout viewport seen at this width (a rotation starts over):
  // a host that shrinks the layout viewport for the keyboard drops below it.
  if (window.innerWidth !== baselineWidth) {
    baselineWidth = window.innerWidth;
    baselineHeight = innerHeight;
  }
  baselineHeight = Math.max(baselineHeight, innerHeight);

  // Not rounded: half a pixel of error shows as a hairline of page.
  const inset = Math.max(0, innerHeight - height - offsetTop);
  const open = inset > KEYBOARD_MIN_PX || baselineHeight - innerHeight > KEYBOARD_MIN_PX;

  return { inset, open, innerHeight, height, offsetTop };
}

type Listener = (state: KeyboardState) => void;

const listeners = new Set<Listener>();
let current: KeyboardState | null = null;
let settleFrame = 0;
let settleUntil = 0;

const same = (a: KeyboardState, b: KeyboardState) =>
  a.inset === b.inset &&
  a.open === b.open &&
  a.innerHeight === b.innerHeight &&
  a.height === b.height &&
  a.offsetTop === b.offsetTop;

function publish(): void {
  const next = measure();
  if (current && same(current, next)) {
    return;
  }
  current = next;
  listeners.forEach((listener) => listener(next));
}

/** Re-measure every frame for a moment: catches values that change between events. */
function settle(): void {
  settleUntil = performance.now() + SETTLE_MS;
  if (settleFrame) {
    return;
  }
  const tick = () => {
    publish();
    settleFrame = performance.now() < settleUntil ? requestAnimationFrame(tick) : 0;
  };
  settleFrame = requestAnimationFrame(tick);
}

function onViewportChange(): void {
  publish();
  settle();
}

function attach(): void {
  // Start over: what was measured while nobody listened may be stale.
  current = null;
  baselineWidth = 0;
  window.visualViewport?.addEventListener('resize', onViewportChange);
  window.visualViewport?.addEventListener('scroll', onViewportChange);
  window.addEventListener('resize', onViewportChange);
  // A focus change starts the keyboard moving before any viewport event.
  document.addEventListener('focusin', settle);
  document.addEventListener('focusout', settle);
}

function detach(): void {
  window.visualViewport?.removeEventListener('resize', onViewportChange);
  window.visualViewport?.removeEventListener('scroll', onViewportChange);
  window.removeEventListener('resize', onViewportChange);
  document.removeEventListener('focusin', settle);
  document.removeEventListener('focusout', settle);
  if (settleFrame) {
    cancelAnimationFrame(settleFrame);
    settleFrame = 0;
  }
  current = null;
}

export function keyboardState(): KeyboardState {
  current ??= measure();
  return current;
}

/** Calls `listener` now and on every change; returns the unsubscribe. */
export function onKeyboardChange(listener: Listener): () => void {
  if (listeners.size === 0) {
    attach();
  }
  listeners.add(listener);
  listener(keyboardState());
  return () => {
    if (listeners.delete(listener) && listeners.size === 0) {
      detach();
    }
  };
}

/** Kept clear above and below a sheet's panel in what the keyboard leaves visible. */
const SHEET_MARGIN = 8;
/** What a centred panel needs at least: below this, it centres in the whole visible area instead. */
const MIN_CENTRED_ROOM = 240;

/**
 * A ref callback for a sheet that keeps the keyboard up (the link sheet):
 * from mount to unmount, in the same frame as each viewport change, the
 * element gets where its panel fits in what the keyboard leaves visible.
 *
 * Measured against the element's own box, not the screen: a sheet opened in
 * a dialog (a bottom sheet, a centred dialog) is bounded by it, since the
 * dialog's transform makes it the containing block. That box may be shorter
 * than the panel, or sit wholly behind the keyboard, so its 100% is no guide.
 * - `--sheet-room`: the height visible above the keyboard, less a margin;
 * - `--sheet-shift-end`: the move (≤ 0) that puts a panel standing on the
 *   box's bottom onto the keyboard instead;
 * - `--sheet-shift-center`: the move that centres a panel centred in the
 *   box in what is visible of it (or, when that is too little, of the
 *   screen);
 * - `data-keyboard="open|closed"`.
 */
export function followVisibleViewport(element: HTMLElement | null): (() => void) | undefined {
  if (!element) {
    return undefined;
  }

  return onKeyboardChange(({ open, height, offsetTop }) => {
    const box = element.getBoundingClientRect();
    const visibleTop = offsetTop;
    const visibleBottom = offsetTop + height;
    const shiftEnd = Math.min(0, visibleBottom - box.bottom);
    const top = Math.max(box.top, visibleTop);
    const bottom = Math.min(box.bottom, visibleBottom);
    const [centreTop, centreBottom] = bottom - top >= MIN_CENTRED_ROOM ? [top, bottom] : [visibleTop, visibleBottom];
    const shiftCenter = (centreTop + centreBottom) / 2 - (box.top + box.bottom) / 2;
    element.style.setProperty('--sheet-room', `${Math.max(0, height - 2 * SHEET_MARGIN)}px`);
    element.style.setProperty('--sheet-shift-end', `${shiftEnd}px`);
    element.style.setProperty('--sheet-shift-center', `${shiftCenter}px`);
    element.dataset['keyboard'] = open ? 'open' : 'closed';
  });
}

/**
 * A ref callback: from mount to unmount the element gets `--kb-inset` (the lift
 * its CSS applies) and `data-keyboard="open|closed"`, set in the same frame as
 * the viewport change. Data attributes and a custom property that React does not
 * manage, so a re-render never resets them.
 */
export function followKeyboard(element: HTMLElement | null): (() => void) | undefined {
  if (!element) {
    return undefined;
  }
  return onKeyboardChange(({ inset, open }) => {
    element.style.setProperty('--kb-inset', `${inset}px`);
    element.dataset['keyboard'] = open ? 'open' : 'closed';
  });
}
