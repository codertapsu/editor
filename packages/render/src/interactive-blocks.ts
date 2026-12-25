import type { openImageViewer } from './image-viewer.js';
import { keepPlace } from './keep-place.js';
import type { EnhanceRichContentOptions } from './models/enhance-options.model.js';
import type { ImageViewer } from './models/image-viewer.model.js';
import type { RichContentTexts } from './models/rich-content-texts.model.js';
import { prefersReducedMotion } from './reduced-motion.js';
import { fill } from './rich-content-texts.js';

export type { EnhanceRichContentOptions } from './models/enhance-options.model.js';
export { prefersReducedMotion } from './reduced-motion.js';

/** Undoes a wiring: its observers and listeners. */
type Unwire = () => void;

/** A page's window, with its globals: IntersectionObserver may be missing in an old webview. */
type View = Window & { IntersectionObserver?: typeof IntersectionObserver };

const NOTHING: Unwire = () => undefined;

/**
 * Whether the reader lets a video play by itself: never under
 * prefers-reduced-motion, nor with the browser's data saver on
 * (navigator.connection.saveData; only Chromium says).
 */
export function readerAllowsAutoplay(view: Window): boolean {
  const connection = (view.navigator as Navigator & { connection?: { saveData?: boolean } }).connection;

  return !prefersReducedMotion(view) && connection?.saveData !== true;
}

/** Plays a video inline (iOS would take it full screen). A refusal, such as an autoplay policy's, leaves it paused. */
function play(video: HTMLVideoElement): void {
  video.playsInline = true;
  // An older WebKit's play() returns nothing; a promise is caught either way.
  void Promise.resolve(video.play()).catch(() => undefined);
}

// Kept for the page's life, so a rewiring (another language) forgets nothing.
/** Paused here, as it left the screen. */
const leaving = new WeakSet<HTMLVideoElement>();
/** Paused by the reader, or played to its end: it stays paused until they play it. */
const declined = new WeakSet<HTMLVideoElement>();

const onPause = (event: Event): void => {
  const video = event.target as HTMLVideoElement;
  if (!leaving.has(video)) {
    declined.add(video);
  }
};
const onPlay = (event: Event): void => {
  declined.delete(event.target as HTMLVideoElement);
};

/**
 * Videos that play by themselves: each plays, muted and inline, while at
 * least half of it is on screen, and pauses when it leaves. One the reader
 * paused stays paused. None plays where the reader does not allow it
 * (readerAllowsAutoplay), nor without IntersectionObserver: they stay as
 * drawn, loading only their metadata.
 */
function playOnScreen(videos: readonly HTMLVideoElement[], view: View): Unwire {
  const Observer = view.IntersectionObserver;
  if (videos.length === 0 || !readerAllowsAutoplay(view) || typeof Observer !== 'function') {
    return NOTHING;
  }
  const observer = new Observer(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target as HTMLVideoElement;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
          leaving.delete(video);
          if (video.paused && !declined.has(video)) {
            video.muted = true;
            play(video);
          }
        } else if (!video.paused) {
          leaving.add(video);
          video.pause();
        }
      }
    },
    { threshold: 0.5 },
  );
  for (const video of videos) {
    video.addEventListener('pause', onPause);
    video.addEventListener('play', onPlay);
    observer.observe(video);
  }

  return () => {
    observer.disconnect();
    for (const video of videos) {
      video.removeEventListener('pause', onPause);
      video.removeEventListener('play', onPlay);
    }
  };
}

/**
 * Videos without controls: each becomes a button that plays or pauses it
 * (a tap, Enter or Space), named for what it does next. The markup keeps
 * their controls, so they play on a page without script; they come off here.
 */
function tapToPlay(videos: readonly HTMLVideoElement[], texts: RichContentTexts): Unwire {
  const name = (video: HTMLVideoElement): void =>
    video.setAttribute('aria-label', video.paused ? texts.videoPlay : texts.videoPause);
  const toggle = (video: HTMLVideoElement): void => {
    if (video.paused) {
      play(video);
    } else {
      video.pause();
    }
  };
  const onClick = (event: Event): void => toggle(event.currentTarget as HTMLVideoElement);
  const onKeyDown = (event: KeyboardEvent): void => {
    if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
      event.preventDefault();
      toggle(event.currentTarget as HTMLVideoElement);
    }
  };
  const onState = (event: Event): void => name(event.target as HTMLVideoElement);

  for (const video of videos) {
    video.controls = false;
    video.tabIndex = 0;
    video.setAttribute('role', 'button');
    name(video);
    video.addEventListener('click', onClick);
    video.addEventListener('keydown', onKeyDown);
    video.addEventListener('play', onState);
    video.addEventListener('pause', onState);
  }

  return () => {
    for (const video of videos) {
      video.removeEventListener('click', onClick);
      video.removeEventListener('keydown', onKeyDown);
      video.removeEventListener('play', onState);
      video.removeEventListener('pause', onState);
    }
  };
}

/**
 * The videos and sound files that go on where they were stopped: those with
 * controls, which show the place and go back from it. One that plays by
 * itself, or over and over, is not followed from its beginning to its end.
 */
const FOLLOWED = 'video.zdoc-video:not(.zdoc-video--autoplay):not(.zdoc-video--bare):not([loop]), audio.zdoc-audio';

/** The heading a table of contents' entry goes to: its place among the markup's h1, h2 and h3 (render-rich-content). */
const TOC_TARGET = /(?:^|\s)zdoc-toc-to-(\d+)(?:\s|$)/;

/**
 * Goes to a heading: opens the folded sections it is in and shows the tab
 * it is in, scrolls it to the top, gliding unless the reader asks for less
 * motion, and moves focus to it, so a keyboard or a screen reader goes on
 * from there. A heading takes focus only from code (tabindex -1), never
 * from Tab.
 */
function goTo(heading: HTMLElement, root: HTMLElement, view: View): void {
  for (let parent = heading.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (parent.tagName === 'DETAILS') {
      (parent as HTMLDetailsElement).open = true;
    }
    if (parent.getAttribute('role') === 'tabpanel' && parent.hidden) {
      root.ownerDocument.getElementById(parent.getAttribute('aria-labelledby') ?? '')?.click();
    }
  }
  if (!heading.hasAttribute('tabindex')) {
    heading.tabIndex = -1;
  }
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ behavior: prefersReducedMotion(view) ? 'auto' : 'smooth', block: 'start' });
}

/**
 * Tables of contents: each entry, text in the markup, becomes a button that
 * goes to its heading. Wired again (another language), the buttons are
 * kept and heard again.
 */
function contents(root: HTMLElement, view: View): Unwire {
  const entries = Array.from(root.querySelectorAll<HTMLElement>('.zdoc-toc__entry'));
  if (entries.length === 0) {
    return NOTHING;
  }
  for (const entry of entries) {
    if (entry.tagName !== 'BUTTON') {
      const button = root.ownerDocument.createElement('button');
      button.type = 'button';
      button.className = entry.className;
      button.textContent = entry.textContent;
      entry.replaceWith(button);
    }
  }
  const onClick = (event: MouseEvent): void => {
    const button = event.target instanceof Element ? event.target.closest('button.zdoc-toc__entry') : null;
    const index = Number(TOC_TARGET.exec(button?.className ?? '')?.[1] ?? Number.NaN);
    const heading = Number.isInteger(index) ? root.querySelectorAll<HTMLElement>('h1, h2, h3')[index] : undefined;
    if (button && heading && root.contains(button)) {
      event.preventDefault();
      goTo(heading, root, view);
    }
  };
  root.addEventListener('click', onClick);

  return () => root.removeEventListener('click', onClick);
}

/** Tells each wiring's ids apart on the page. */
let wirings = 0;

/** The tab each group shows, kept when it is wired again (another language). */
const shownTabs = new WeakMap<HTMLElement, number>();

/**
 * One group of tabs, as WAI-ARIA's tabs pattern has it: a row of tabs made
 * from the titles, over the panel of the one selected, the first at first.
 * The selected tab is the row's one stop for Tab (a roving tabindex); the
 * arrows move along the row, round from end to end, Home and End to either
 * end, each showing its panel at once (they are all on the page already).
 * The titles stay in the markup, hidden here: without script each heads its
 * panel. Wired again, the row is made again, on the same tab.
 */
function tabGroup(group: HTMLElement): Unwire {
  const sections = Array.from(group.children).filter((child): child is HTMLElement =>
    child.classList.contains('zdoc-tab'),
  );
  if (sections.length === 0) {
    return NOTHING;
  }
  const doc = group.ownerDocument;
  const id = `zdoc-tabs-${++wirings}`;
  group.querySelector(':scope > .zdoc-tabs__list')?.remove();
  const list = doc.createElement('div');
  list.className = 'zdoc-tabs__list';
  list.setAttribute('role', 'tablist');
  const tabs = sections.map((section, index) => {
    const panel = section.querySelector<HTMLElement>(':scope > .zdoc-tab__panel') ?? section;
    const tab = doc.createElement('button');
    tab.type = 'button';
    tab.className = 'zdoc-tabs__tab';
    tab.id = `${id}-tab-${index}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `${id}-panel-${index}`);
    tab.textContent = section.querySelector(':scope > .zdoc-tab__title')?.textContent ?? '';
    panel.id = `${id}-panel-${index}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    panel.tabIndex = 0;
    list.append(tab);
    return { tab, panel };
  });
  group.prepend(list);
  group.classList.add('zdoc-tabs--wired');

  const select = (index: number, focus: boolean): void => {
    tabs.forEach(({ tab, panel }, at) => {
      tab.setAttribute('aria-selected', String(at === index));
      tab.tabIndex = at === index ? 0 : -1;
      panel.hidden = at !== index;
    });
    shownTabs.set(group, index);
    if (focus) {
      tabs[index].tab.focus();
    }
  };
  select(Math.min(shownTabs.get(group) ?? 0, tabs.length - 1), false);

  const indexOf = (target: EventTarget | null): number =>
    target instanceof Element ? tabs.findIndex(({ tab }) => tab === target.closest('[role="tab"]')) : -1;
  const onClick = (event: MouseEvent): void => {
    const at = indexOf(event.target);
    if (at >= 0) {
      select(at, false);
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const at = indexOf(event.target);
    const last = tabs.length - 1;
    const moves: Readonly<Record<string, number>> = {
      ArrowRight: at === last ? 0 : at + 1,
      ArrowLeft: at === 0 ? last : at - 1,
      Home: 0,
      End: last,
    };
    const to = moves[event.key] as number | undefined;
    if (at >= 0 && to !== undefined) {
      event.preventDefault();
      select(to, true);
    }
  };
  list.addEventListener('click', onClick);
  list.addEventListener('keydown', onKeyDown);

  return () => {
    list.removeEventListener('click', onClick);
    list.removeEventListener('keydown', onKeyDown);
  };
}

/** How long a strip's scroll rests before its slide counts as shown: a swipe's glide ends first. */
export const CAROUSEL_SETTLE_MS = 120;

/**
 * One carousel, as WAI-ARIA's carousel pattern has it, without rotation: it
 * never moves by itself. It and its slides say what they are (a carousel,
 * slides named "2 of 5"). With two slides or more: a button to the one
 * before and one to the one after (44 px), and between them the count,
 * "2 / 5", which a screen reader hears politely whenever the slide changes,
 * by a button or a swipe ("Slide 2 of 5"); not on arrival, the count is in
 * place before the region is. A button at an end says it does nothing
 * (aria-disabled), so focus stays on it. The strip glides from slide to
 * slide unless the reader asks for less motion. Wired again, the buttons
 * are made again.
 */
function carousel(box: HTMLElement, texts: RichContentTexts, view: View): Unwire {
  const track = box.querySelector<HTMLElement>(':scope > .zdoc-carousel__track');
  const slides = Array.from(track?.children ?? []).filter((child): child is HTMLElement =>
    child.classList.contains('zdoc-carousel__slide'),
  );
  if (!track || slides.length === 0) {
    return NOTHING;
  }
  const doc = box.ownerDocument;
  const total = slides.length;
  box.querySelector(':scope > .zdoc-carousel__controls')?.remove();
  box.setAttribute('role', 'group');
  box.setAttribute('aria-roledescription', texts.carousel);
  slides.forEach((slide, index) => {
    slide.setAttribute('role', 'group');
    slide.setAttribute('aria-roledescription', texts.slide);
    slide.setAttribute('aria-label', fill(texts.slideLabel, { current: index + 1, total }));
  });
  if (total < 2) {
    return NOTHING;
  }

  const button = (label: string, icon: 'chevron-left' | 'chevron-right'): HTMLButtonElement => {
    const control = doc.createElement('button');
    control.type = 'button';
    control.className = 'zdoc-carousel__button';
    control.setAttribute('aria-label', label);
    const glyph = doc.createElement('span');
    glyph.className = `zdoc-icon zdoc-icon--${icon}`;
    glyph.setAttribute('aria-hidden', 'true');
    control.append(glyph);
    return control;
  };
  const previous = button(texts.slidePrevious, 'chevron-left');
  const next = button(texts.slideNext, 'chevron-right');
  const count = doc.createElement('p');
  count.className = 'zdoc-carousel__count';
  count.setAttribute('aria-live', 'polite');
  const seen = doc.createElement('span');
  seen.setAttribute('aria-hidden', 'true');
  const heard = doc.createElement('span');
  heard.className = 'zdoc-visually-hidden';
  count.append(seen, heard);
  const controls = doc.createElement('div');
  controls.className = 'zdoc-carousel__controls';
  controls.append(previous, count, next);

  let current = -1;
  const show = (index: number): void => {
    if (index === current) {
      return;
    }
    current = index;
    seen.textContent = `${index + 1} / ${total}`;
    heard.textContent = fill(texts.slideCount, { current: index + 1, total });
    previous.setAttribute('aria-disabled', String(index === 0));
    next.setAttribute('aria-disabled', String(index === total - 1));
  };
  const inView = (): number =>
    Math.min(total - 1, Math.max(0, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
  show(inView());
  box.append(controls);
  box.classList.add('zdoc-carousel--wired');

  const go = (index: number): void => {
    track.scrollTo({ left: index * track.clientWidth, behavior: prefersReducedMotion(view) ? 'auto' : 'smooth' });
    show(index);
  };
  const onPrevious = (): void => {
    if (current > 0) {
      go(current - 1);
    }
  };
  const onNext = (): void => {
    if (current < total - 1) {
      go(current + 1);
    }
  };
  let settling: ReturnType<typeof setTimeout> | undefined;
  const onScroll = (): void => {
    clearTimeout(settling);
    settling = setTimeout(() => show(inView()), CAROUSEL_SETTLE_MS);
  };
  previous.addEventListener('click', onPrevious);
  next.addEventListener('click', onNext);
  track.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    clearTimeout(settling);
    previous.removeEventListener('click', onPrevious);
    next.removeEventListener('click', onNext);
    track.removeEventListener('scroll', onScroll);
  };
}

/**
 * Chips that say what they point at now, a day that reads as today has it,
 * and a to-do beside its task (liveChips): a chunk of its own, for content
 * with a chip on a page that lends something to draw it by. One that fails
 * to load leaves them as they are stored.
 */
function chips(root: HTMLElement, texts: RichContentTexts, options: EnhanceRichContentOptions): Unwire {
  const { references = {}, locale } = options;
  if ((!options.references && !locale) || !root.querySelector('[class*="zdoc-ref-"]')) {
    return NOTHING;
  }
  let gone = false;
  let undo = NOTHING;
  import(/* webpackChunkName: "rich-content-chips" */ './live-chips.js').then(
    ({ liveChips }) => {
      if (!gone) {
        undo = liveChips(root, { references, locale, texts });
      }
    },
    () => undefined,
  );

  return () => {
    gone = true;
    undo();
  };
}

/**
 * Links that stand alone on their line, drawn as cards (linkCards): a chunk
 * of its own, for content with one on a page that lends what knows the pages
 * they lead to. One that fails to load leaves them links.
 */
function cards(root: HTMLElement, { linkPreview }: EnhanceRichContentOptions): Unwire {
  if (!linkPreview || !root.querySelector('.zdoc-link-alone')) {
    return NOTHING;
  }
  let gone = false;
  let undo = NOTHING;
  import(/* webpackChunkName: "rich-content-link-cards" */ './link-cards.js').then(
    ({ linkCards }) => {
      if (!gone) {
        undo = linkCards(root, linkPreview);
      }
    },
    () => undefined,
  );

  return () => {
    gone = true;
    undo();
  };
}

/** How far a pointer may move between its press and its click and still tap a picture, not swipe a carousel. */
const PICTURE_TAP_SLOP = 10;

/**
 * The picture viewer, loaded on the first picture opened, since most
 * readers open none: its own chunk, which keeps this one small. Named for
 * webpack as the editor's import of it is, so a page with both shares one
 * chunk. One that fails to load is asked for again on the next press.
 */
let viewerModule: Promise<typeof openImageViewer> | null = null;
function loadViewer(): Promise<typeof openImageViewer> {
  viewerModule ??= import(/* webpackChunkName: "image-viewer" */ './image-viewer.js').then(
    (module) => module.openImageViewer,
    (error: unknown) => {
      viewerModule = null;
      throw error;
    },
  );
  return viewerModule;
}

/**
 * Pictures, a carousel's slides among them: each becomes a button that
 * opens the picture viewer on it (a tap or a click, Enter, or Space as it
 * comes up, as a button's does), with every picture of the content in
 * order. Named by its description, or, without one, as the viewer names it
 * ("Picture 2 of 5"). A press that ends a swipe, its pointer moved or its
 * carousel scrolled, opens nothing. The markup stays a plain picture; the
 * button's attributes come off when it is unwired.
 */
function pictures(root: HTMLElement, texts: RichContentTexts, history: boolean): Unwire {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>('img.zdoc-image'));
  if (images.length === 0) {
    return NOTHING;
  }
  let viewer: ImageViewer | null = null;
  let loading = false;
  let gone = false;
  /** Where the last press went down, and how far its carousel had scrolled. */
  let pressed: { x: number; y: number; scroll: number } | null = null;
  /** The picture Space went down on: it opens as Space comes up. */
  let spaced: EventTarget | null = null;

  const open = (image: HTMLImageElement): void => {
    if (loading || viewer) {
      return;
    }
    loading = true;
    loadViewer().then(
      (openImageViewer) => {
        loading = false;
        if (gone || !image.isConnected) {
          return;
        }
        viewer = openImageViewer(
          images.map((each) => ({ src: each.getAttribute('src') ?? '', alt: each.getAttribute('alt') })),
          images.indexOf(image),
          {
            texts,
            history,
            opener: image,
            onClose: () => {
              viewer = null;
            },
          },
        );
      },
      () => {
        // Offline, say: the picture stays as it is, and the next press tries again.
        loading = false;
      },
    );
  };
  const scrolled = (image: HTMLImageElement): number =>
    image.closest<HTMLElement>('.zdoc-carousel__track')?.scrollLeft ?? 0;
  const onPointerDown = (event: PointerEvent): void => {
    pressed = { x: event.clientX, y: event.clientY, scroll: scrolled(event.currentTarget as HTMLImageElement) };
  };
  const onClick = (event: MouseEvent): void => {
    const image = event.currentTarget as HTMLImageElement;
    const swiped =
      pressed !== null &&
      (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > PICTURE_TAP_SLOP ||
        Math.abs(scrolled(image) - pressed.scroll) > 1);
    pressed = null;
    if (!swiped) {
      // Handled here: a page's own click handler can tell (defaultPrevented).
      event.preventDefault();
      open(image);
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.repeat) {
      event.preventDefault();
      open(event.currentTarget as HTMLImageElement);
    } else if (event.key === ' ') {
      // Not the page's scroll; the viewer opens as Space comes up, so that
      // its keyup never lands on the viewer's Close button.
      event.preventDefault();
      spaced = event.currentTarget;
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === ' ' && spaced === event.currentTarget) {
      spaced = null;
      open(event.currentTarget as HTMLImageElement);
    }
  };

  images.forEach((image, index) => {
    image.tabIndex = 0;
    image.setAttribute('role', 'button');
    image.setAttribute('aria-haspopup', 'dialog');
    if (!image.getAttribute('alt')?.trim()) {
      image.setAttribute('aria-label', fill(texts.viewerCount, { current: index + 1, total: images.length }));
    }
    image.addEventListener('pointerdown', onPointerDown);
    image.addEventListener('click', onClick);
    image.addEventListener('keydown', onKeyDown);
    image.addEventListener('keyup', onKeyUp);
  });

  return () => {
    gone = true;
    viewer?.close();
    for (const image of images) {
      image.removeEventListener('pointerdown', onPointerDown);
      image.removeEventListener('click', onClick);
      image.removeEventListener('keydown', onKeyDown);
      image.removeEventListener('keyup', onKeyUp);
      for (const name of ['tabindex', 'role', 'aria-haspopup', 'aria-label']) {
        image.removeAttribute(name);
      }
    }
  };
}

/**
 * The read view's interactive blocks in `root`, wired in code, where the
 * sanitizer lets no markup do it: videos that play by themselves, videos
 * without controls, tables of contents, tabs, carousels, pictures, which
 * open in the picture viewer (image-viewer, loaded on the first opened), and
 * chips, which say what they point at now, and links alone on their line,
 * which become cards (live-chips and link-cards, each loaded with the first
 * the page lends something for). Returns what undoes it, for the content's replacement or the
 * component's end; an open viewer closes with it.
 */
export function enhanceRichContent(
  root: HTMLElement,
  texts: RichContentTexts,
  options: EnhanceRichContentOptions = {},
): Unwire {
  const view: View | null = root.ownerDocument.defaultView;
  if (!view) {
    return NOTHING;
  }
  const videos = (selector: string) => Array.from(root.querySelectorAll<HTMLVideoElement>(selector));
  const { storage } = options;
  const unwire = [
    playOnScreen(videos('video.zdoc-video--autoplay'), view),
    tapToPlay(videos('video.zdoc-video--bare'), texts),
    ...(storage
      ? Array.from(root.querySelectorAll<HTMLMediaElement>(FOLLOWED), (player) => keepPlace(player, storage))
      : []),
    contents(root, view),
    ...Array.from(root.querySelectorAll<HTMLElement>('.zdoc-tabs'), (group) => tabGroup(group)),
    ...Array.from(root.querySelectorAll<HTMLElement>('.zdoc-carousel'), (box) => carousel(box, texts, view)),
    pictures(root, texts, options.viewerHistory !== false),
    chips(root, texts, options),
    cards(root, options),
  ];

  return () => unwire.forEach((step) => step());
}
