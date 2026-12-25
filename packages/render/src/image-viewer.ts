import { safeMediaSrc } from '@codertapsu/editor-core';

import type { ImageViewer, ImageViewerOptions, ViewerImage } from './models/image-viewer.model.js';
import { prefersReducedMotion } from './reduced-motion.js';
import { fill } from './rich-content-texts.js';

export type { ImageViewer, ImageViewerOptions, ViewerImage } from './models/image-viewer.model.js';

/** The zoom a picture opens at, fitted to the screen, and the most it zooms. */
const FIT = 1;
const MOST = 5;
/** Where a double tap or a double click zooms to from the fit. */
const DOUBLE = 2.5;
/** What each + or − (a button or a key) multiplies or divides the zoom by. */
const STEP = 1.5;
/** How far a finger may move and still tap; how soon and how near a second tap makes a double tap. */
const TAP_SLOP = 10;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 30;
/** How far a swipe goes to turn the picture or to close the viewer: this many pixels, or this share of the screen. */
const SWIPE = 48;
const SWIPE_SHARE = 0.15;
/** How far an arrow key moves a zoomed picture, as a share of the screen. */
const KEY_PAN = 0.1;
/** How long after the wheel's last turn the picture glides again, as it does for the buttons. */
const WHEEL_REST_MS = 200;
/** The key in history.state that marks the viewer's own entry. */
const ENTRY = 'zdocImageViewer';

interface Point {
  x: number;
  y: number;
}

/** Which way each arrow key looks along a zoomed picture, or turns to the next one. */
const ARROWS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** One finger or the mouse down: a pan once zoomed, else a swipe, or a tap while it hardly moves. */
interface Drag {
  kind: 'drag';
  /** Where it went down, and where the picture was then. */
  from: Point;
  at: Point;
  /** Which way a swipe goes, once it has moved. */
  axis: 'x' | 'y' | null;
  moved: boolean;
}

/** Two fingers down: a pinch, about their midpoint, which the picture follows. */
interface Pinch {
  kind: 'pinch';
  /** How far apart the fingers were, their midpoint from the stage's centre, and the zoom and place then. */
  distance: number;
  middle: Point;
  zoom: number;
  at: Point;
}

/** Tells the viewers apart: their ids on the page, and their history entries across its reloads. */
let opened = 0;
/** The viewer open now: one at a time. */
let shown: ImageViewer | null = null;
/** A viewer's own history.back(), under way: the next viewer adds its entry once it has landed. */
let leaving: Promise<void> | null = null;

/**
 * Resolves once a viewer's own history.back() has landed, on its popstate,
 * or after a second if none comes. Until then an entry added would be the
 * one that back() takes away, and its popstate would close the new viewer.
 */
function settle(view: Window): Promise<void> {
  const landed = new Promise<void>((resolve) => {
    const done = (): void => {
      view.removeEventListener('popstate', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 1000);
    view.addEventListener('popstate', done);
  });
  void landed.then(() => {
    if (leaving === landed) {
      leaving = null;
    }
  });
  return landed;
}

/**
 * Escape closes the viewer on its keydown; a host whose own overlay closes
 * on Escape's keyup, heard on the document, would close that too. So the
 * keyup that follows is swallowed once, at the window, before the document
 * hears it. Focus leaving the window, after which no keyup comes here,
 * disarms it, so it never eats a later press.
 */
function swallowEscapeKeyup(view: Window): void {
  const disarm = (): void => {
    view.removeEventListener('keyup', swallow, true);
    view.removeEventListener('blur', disarm);
  };
  const swallow = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      disarm();
    }
  };
  view.addEventListener('keyup', swallow, true);
  view.addEventListener('blur', disarm);
}

/**
 * Opens pictures full screen, at `images[index]`: a modal dialog over the
 * page, built in code (the read view's markup holds no control) and drawn
 * by content.css (.zdoc-viewer).
 *
 * - Zoom, from the fit (1×) to 5×: a pinch; a double tap or a double click,
 *   to 2.5× about the point pressed and back; Ctrl or ⌘ with the wheel, as
 *   a touchpad's pinch arrives; the + and − buttons and keys, and 0 for the
 *   fit. A zoomed picture pans with a drag, the wheel or the arrow keys,
 *   never past its edges.
 * - The pictures in order: a swipe left or right while not zoomed, the
 *   arrow keys, and the Previous and Next buttons. Its name, "Picture 2 of
 *   5", is said politely as it changes; a picture's description is its
 *   caption.
 * - It closes with Escape, its Close button, a swipe down while not zoomed,
 *   or the browser's Back: opening adds an entry to the history (unless
 *   `history` is false), which Back takes away. Closing another way takes
 *   the entry back with history.back(), and only while it is still the
 *   page's current entry, so a page that has moved on is never sent back.
 * - Focus moves to its Close button and stays inside it (Tab wraps); when
 *   it closes, focus goes back to `opener`. The page under it does not
 *   scroll. Under prefers-reduced-motion nothing fades or glides.
 *
 * It shows only the pictures it is given, each source checked again
 * (safeMediaSrc): one that fails is left out, and with none left nothing
 * opens. Opening a viewer closes the one open.
 */
export function openImageViewer(
  images: readonly ViewerImage[],
  index: number,
  options: ImageViewerOptions,
): ImageViewer {
  const pictures = images.flatMap((image, at) => {
    const src = safeMediaSrc(image.src);
    return src ? [{ src, alt: typeof image.alt === 'string' ? image.alt.trim() : '', at }] : [];
  });
  const doc = options.opener?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
  const view = doc?.defaultView;
  if (!doc || !view || pictures.length === 0) {
    return { close: () => undefined };
  }
  shown?.close();

  const { texts } = options;
  const total = pictures.length;
  const id = `zdoc-viewer-${++opened}`;
  const mark = `${Date.now().toString(36)}-${opened}`;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    node.className = className;
    return node;
  };
  const button = (label: string, icon: string, modifier: string): HTMLButtonElement => {
    const control = element('button', `zdoc-viewer__button zdoc-viewer__button--${modifier}`);
    control.type = 'button';
    control.setAttribute('aria-label', label);
    const glyph = element('span', `zdoc-icon zdoc-icon--${icon}`);
    glyph.setAttribute('aria-hidden', 'true');
    control.append(glyph);
    return control;
  };

  const root = element('div', 'zdoc-viewer');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', `${id}-count`);
  root.setAttribute('aria-describedby', `${id}-caption`);
  // A press on the picture or around it keeps focus in the dialog, where its keys are heard.
  root.tabIndex = -1;
  root.classList.toggle('zdoc-viewer--animate', !prefersReducedMotion(view));
  const stage = element('div', 'zdoc-viewer__stage');
  const count = element('p', 'zdoc-viewer__count');
  count.id = `${id}-count`;
  // What a screen reader hears as the picture turns: its count and its
  // description, since the picture itself never takes focus. Unseen: the
  // count shows, and the caption.
  const live = element('p', 'zdoc-viewer__live');
  live.setAttribute('aria-live', 'polite');
  const closeButton = button(texts.viewerClose, 'close', 'close');
  const bar = element('div', 'zdoc-viewer__bar');
  bar.append(count, live, closeButton);
  const previous = button(texts.viewerPrevious, 'chevron-left', 'previous');
  const next = button(texts.viewerNext, 'chevron-right', 'next');
  // The description, shown; a screen reader hears it as the dialog's own as
  // it opens, and on each turn with the count (live), never twice.
  const caption = element('p', 'zdoc-viewer__caption');
  caption.id = `${id}-caption`;
  caption.setAttribute('aria-hidden', 'true');
  const zoomOut = button(texts.viewerZoomOut, 'remove', 'zoom-out');
  const fit = button(texts.viewerZoomReset, 'fit-screen', 'fit');
  const zoomIn = button(texts.viewerZoomIn, 'add', 'zoom-in');
  const zoomBar = element('div', 'zdoc-viewer__zoom');
  zoomBar.append(zoomOut, fit, zoomIn);
  const foot = element('div', 'zdoc-viewer__foot');
  foot.append(caption, zoomBar);
  const turns = total > 1 ? [previous, next] : [];
  root.append(stage, bar, ...turns, foot);
  // In the order Tab visits them.
  const stops = [closeButton, ...turns, zoomOut, fit, zoomIn];

  let current = 0;
  let image = element('img', 'zdoc-viewer__image');
  let zoom = FIT;
  let x = 0;
  let y = 0;

  /** How far the picture may move from the centre: none until, zoomed, it overflows the stage. */
  const room = (): Point => ({
    x: Math.max(0, (image.offsetWidth * zoom - stage.clientWidth) / 2),
    y: Math.max(0, (image.offsetHeight * zoom - stage.clientHeight) / 2),
  });
  /**
   * Draws the picture at its zoom and place, kept within its room (a hair
   * over the fit is the fit), and says which zoom buttons do nothing now.
   * The transform is set through the CSSOM, which a content security policy
   * allows, unlike a style attribute in markup.
   */
  const draw = (): void => {
    if (zoom < FIT * 1.01) {
      zoom = FIT;
    }
    const limit = room();
    x = Math.min(limit.x, Math.max(-limit.x, x));
    y = Math.min(limit.y, Math.max(-limit.y, y));
    image.style.transform = zoom === FIT ? '' : `translate(${x}px, ${y}px) scale(${zoom})`;
    root.classList.toggle('zdoc-viewer--zoomed', zoom > FIT);
    zoomOut.setAttribute('aria-disabled', String(zoom === FIT));
    fit.setAttribute('aria-disabled', String(zoom === FIT));
    zoomIn.setAttribute('aria-disabled', String(zoom === MOST));
  };
  /** A point on screen, from the stage's centre, where an unmoved picture's centre is. */
  const fromCentre = (clientX: number, clientY: number): Point => {
    const box = stage.getBoundingClientRect();
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
  };
  /** Zooms to `scale` (within 1× and 5×), the point `about` staying where it is on screen. */
  const zoomTo = (scale: number, about: Point = { x: 0, y: 0 }): void => {
    const to = Math.min(MOST, Math.max(FIT, scale));
    x = about.x - ((about.x - x) * to) / zoom;
    y = about.y - ((about.y - y) * to) / zoom;
    zoom = to;
    draw();
  };
  /** A double tap or a double click: 2.5× about the point pressed, or back to the fit. */
  const toggle = (clientX: number, clientY: number): void =>
    zoomTo(zoom > FIT ? FIT : DOUBLE, fromCentre(clientX, clientY));
  /** Shows picture `at` whole: a new image, so that nothing of the last one's zoom glides into it. */
  const show = (at: number): void => {
    const picture = pictures[at];
    current = at;
    image = element('img', 'zdoc-viewer__image');
    image.alt = picture.alt;
    image.draggable = false;
    image.src = picture.src;
    stage.replaceChildren(image);
    count.textContent = fill(texts.viewerCount, { current: at + 1, total });
    const described = picture.alt.trim();
    live.textContent = described ? `${count.textContent}: ${described}` : count.textContent;
    caption.textContent = picture.alt;
    caption.hidden = picture.alt === '';
    previous.setAttribute('aria-disabled', String(at === 0));
    next.setAttribute('aria-disabled', String(at === total - 1));
    zoom = FIT;
    draw();
  };
  /** Turns to the picture `step` away, if there is one: whether it did. */
  const turn = (step: number): boolean => {
    const at = current + step;
    if (at < 0 || at >= total) {
      return false;
    }
    show(at);
    return true;
  };

  // The pointer: pinch, pan, swipe, double tap.
  const pointers = new Map<number, Point>();
  let gesture: Drag | Pinch | null = null;
  /** A finger's or a pen's last tap, for a double tap. */
  let tapped: (Point & { time: number }) | null = null;
  /**
   * The mouse's presses on the stage since a finger's: a double click
   * zooms only when both its clicks were on the stage, not when its first
   * opened the viewer, nor when it is a double tap's.
   */
  let clicks = 0;
  let wheeling: ReturnType<typeof setTimeout> | undefined;

  /** The gesture the pointers down now make: a pinch with two, a drag with one. */
  const begin = (before: Drag | Pinch | null): void => {
    const [a, b] = Array.from(pointers.values());
    if (pointers.size >= 2) {
      gesture = {
        kind: 'pinch',
        distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        middle: fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2),
        zoom,
        at: { x, y },
      };
    } else if (pointers.size === 1) {
      // A finger left down after a pinch pans on: it never taps.
      gesture = { kind: 'drag', from: a, at: { x, y }, axis: null, moved: before?.kind === 'pinch' };
    } else {
      gesture = null;
    }
  };
  /** A finger's or a pen's tap: the second, soon and near enough, is a double tap. */
  const onTap = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') {
      return;
    }
    const now = Date.now();
    if (
      tapped &&
      now - tapped.time < DOUBLE_TAP_MS &&
      Math.hypot(event.clientX - tapped.x, event.clientY - tapped.y) < DOUBLE_TAP_SLOP
    ) {
      tapped = null;
      toggle(event.clientX, event.clientY);
    } else {
      tapped = { x: event.clientX, y: event.clientY, time: now };
    }
  };
  const onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    clicks = event.pointerType === 'mouse' ? clicks + 1 : 0;
    try {
      // So that a drag goes on outside the stage.
      stage.setPointerCapture(event.pointerId);
    } catch {
      // A pointer already up cannot be captured; the gesture still runs while it is over the stage.
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    root.classList.add('zdoc-viewer--moving');
    begin(gesture);
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!pointers.has(event.pointerId)) {
      return;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesture?.kind === 'pinch') {
      const [a, b] = Array.from(pointers.values());
      const middle = fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2);
      const scale = Math.min(MOST, Math.max(FIT, (gesture.zoom * Math.hypot(b.x - a.x, b.y - a.y)) / gesture.distance));
      // What was under the fingers' midpoint stays under it, as it moves.
      x = middle.x - ((gesture.middle.x - gesture.at.x) * scale) / gesture.zoom;
      y = middle.y - ((gesture.middle.y - gesture.at.y) * scale) / gesture.zoom;
      zoom = scale;
      draw();
    } else if (gesture?.kind === 'drag') {
      const dx = event.clientX - gesture.from.x;
      const dy = event.clientY - gesture.from.y;
      if (!gesture.moved && Math.hypot(dx, dy) < TAP_SLOP) {
        return;
      }
      gesture.moved = true;
      if (zoom > FIT) {
        x = gesture.at.x + dx;
        y = gesture.at.y + dy;
        draw();
      } else {
        // The picture follows the finger: sideways to turn, down to close.
        gesture.axis ??= Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
        image.style.transform = gesture.axis === 'x' ? `translate(${dx}px, 0)` : `translate(0, ${Math.max(0, dy)}px)`;
      }
    }
  };
  const onPointerUp = (event: PointerEvent): void => {
    if (!pointers.delete(event.pointerId)) {
      return;
    }
    const ended = gesture;
    begin(ended);
    if (gesture) {
      return;
    }
    root.classList.remove('zdoc-viewer--moving');
    if (ended?.kind !== 'drag' || event.type === 'pointercancel') {
      draw();
      return;
    }
    if (!ended.moved) {
      onTap(event);
      return;
    }
    const dx = event.clientX - ended.from.x;
    const dy = event.clientY - ended.from.y;
    const far = (distance: number, side: number): boolean => distance > Math.max(SWIPE, side * SWIPE_SHARE);
    if (zoom === FIT && ended.axis === 'x' && far(Math.abs(dx), stage.clientWidth) && turn(dx < 0 ? 1 : -1)) {
      return;
    }
    if (zoom === FIT && ended.axis === 'y' && far(dy, stage.clientHeight)) {
      end(false);
      return;
    }
    // Not far enough, or no picture that way: back into place.
    draw();
  };
  const onDoubleClick = (event: MouseEvent): void => {
    if (clicks >= 2) {
      toggle(event.clientX, event.clientY);
    }
  };
  /** Whether the wheel turns over the caption, where it holds more than it shows. */
  const overLongCaption = (event: WheelEvent): boolean =>
    event.target instanceof Node && caption.contains(event.target) && caption.scrollHeight > caption.clientHeight;
  const onWheel = (event: WheelEvent): void => {
    // A caption too long to show whole scrolls under the wheel, as text does,
    // and hands no scroll on to the page (overscroll-behavior). Anywhere else
    // the page under the viewer never scrolls.
    if (!event.ctrlKey && !event.metaKey && overLongCaption(event)) {
      return;
    }
    event.preventDefault();
    // Lines (Firefox's mouse wheel) and pages, in pixels.
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
    // Each turn lands at once: a glide to each would trail behind the wheel.
    root.classList.add('zdoc-viewer--moving');
    clearTimeout(wheeling);
    wheeling = setTimeout(() => {
      if (pointers.size === 0) {
        root.classList.remove('zdoc-viewer--moving');
      }
    }, WHEEL_REST_MS);
    if (event.ctrlKey || event.metaKey) {
      // Ctrl or ⌘ with the wheel, as a touchpad's pinch arrives too: zoom about the pointer, a notch at most a quarter.
      const delta = Math.min(25, Math.max(-25, event.deltaY * unit));
      zoomTo(zoom * Math.exp(-delta / 100), fromCentre(event.clientX, event.clientY));
    } else if (zoom > FIT) {
      x -= event.deltaX * unit;
      y -= event.deltaY * unit;
      draw();
    }
  };

  // The keyboard.
  /** Tab and Shift+Tab go round the viewer's buttons, never out of it. */
  const wrap = (event: KeyboardEvent): void => {
    const at = stops.indexOf(doc.activeElement as HTMLButtonElement);
    if (event.shiftKey ? at <= 0 : at < 0 || at === stops.length - 1) {
      event.preventDefault();
      stops[event.shiftKey ? stops.length - 1 : 0].focus();
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Tab') {
      wrap(event);
      return;
    }
    // The browser's own shortcuts stay its own: Ctrl and + zooms the page.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const arrow = ARROWS[event.key] as Point | undefined;
    if (event.key === 'Escape') {
      swallowEscapeKeyup(view);
      end(false);
    } else if (arrow && zoom > FIT) {
      // Zoomed, the arrows look along the picture.
      x -= arrow.x * stage.clientWidth * KEY_PAN;
      y -= arrow.y * stage.clientHeight * KEY_PAN;
      draw();
    } else if (arrow && arrow.x !== 0) {
      turn(arrow.x);
    } else if (event.key === '+' || event.key === '=') {
      zoomTo(zoom * STEP);
    } else if (event.key === '-') {
      zoomTo(zoom / STEP);
    } else if (event.key === '0') {
      zoomTo(FIT);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  /** Focus that leaves the viewer, moved by a script or a screen reader, comes back to it. */
  const onFocusIn = (event: FocusEvent): void => {
    if (!(event.target instanceof Node) || !root.contains(event.target)) {
      closeButton.focus({ preventScroll: true });
    }
  };

  // The history.
  /** Whether the page's current entry is this viewer's own. */
  const ours = (): boolean => {
    const state: unknown = view.history.state;
    return typeof state === 'object' && state !== null && (state as Record<string, unknown>)[ENTRY] === mark;
  };
  let entry = false;
  /** Back, or a jump further, left the viewer's entry: it closes, its entry gone already. */
  const onPopState = (): void => {
    if (!ours()) {
      end(true);
    }
  };
  /** Adds the viewer's entry over the page's, keeping the page's state in it, where a router may read it. */
  const addEntry = (): void => {
    if (ended) {
      return;
    }
    const state: unknown = view.history.state;
    try {
      view.history.pushState({ ...(typeof state === 'object' && state !== null ? state : {}), [ENTRY]: mark }, '');
    } catch {
      // A page that may not change its history: the viewer works without Back.
      return;
    }
    entry = true;
    view.addEventListener('popstate', onPopState);
  };

  let ended = false;
  // The page stops scrolling, whichever of the two scrolls it; each gets back what it had.
  const locked = [doc.documentElement, doc.body].map((part) => ({ part, overflow: part.style.overflow }));
  /** Closes it: `popped` when Back took its entry away already. */
  const end = (popped: boolean): void => {
    if (ended) {
      return;
    }
    ended = true;
    clearTimeout(wheeling);
    doc.removeEventListener('focusin', onFocusIn);
    view.removeEventListener('popstate', onPopState);
    view.removeEventListener('resize', draw);
    root.remove();
    for (const { part, overflow } of locked) {
      part.style.overflow = overflow;
    }
    if (entry && !popped && ours()) {
      leaving = settle(view);
      view.history.back();
    }
    if (options.opener?.isConnected) {
      options.opener.focus({ preventScroll: true });
    }
    if (shown === viewer) {
      shown = null;
    }
    options.onClose?.();
  };
  const viewer: ImageViewer = { close: () => end(false) };
  shown = viewer;

  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('pointercancel', onPointerUp);
  stage.addEventListener('dblclick', onDoubleClick);
  root.addEventListener('wheel', onWheel, { passive: false });
  root.addEventListener('keydown', onKeyDown);
  closeButton.addEventListener('click', () => end(false));
  previous.addEventListener('click', () => turn(-1));
  next.addEventListener('click', () => turn(1));
  zoomOut.addEventListener('click', () => zoomTo(zoom / STEP));
  fit.addEventListener('click', () => zoomTo(FIT));
  zoomIn.addEventListener('click', () => zoomTo(zoom * STEP));

  show(
    Math.max(
      0,
      pictures.findIndex((picture) => picture.at >= index),
    ),
  );
  for (const { part } of locked) {
    part.style.overflow = 'hidden';
  }
  // A phone draws the tint of what is selected, and its two handles, over everything: over the viewer too.
  const selection = doc.getSelection();
  if (selection && !selection.isCollapsed) {
    selection.removeAllRanges();
  }
  // Over the page; inside a native dialog the opener is in, where the page around it is inert.
  (options.opener?.closest('dialog[open]') ?? doc.body).append(root);
  view.addEventListener('resize', draw);
  doc.addEventListener('focusin', onFocusIn);
  closeButton.focus({ preventScroll: true });
  if (options.history !== false) {
    if (leaving) {
      void leaving.then(addEntry);
    } else {
      addEntry();
    }
  }
  return viewer;
}
