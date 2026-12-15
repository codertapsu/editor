import type { RichContentTexts } from './models/rich-content-texts.model.js';
import { fill } from './rich-content-texts.js';

/** Undoes a wiring: its observers and listeners. */
type Unwire = () => void;

/** A page's window, with its globals: IntersectionObserver may be missing in an old webview. */
type View = Window & { IntersectionObserver?: typeof IntersectionObserver };

const NOTHING: Unwire = () => undefined;

/** Whether the reader asks for less motion: no video plays by itself, no scroll glides. */
export function prefersReducedMotion(view: Window): boolean {
  return view.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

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
 * The read view's interactive blocks in `root`, wired in code, where the
 * sanitizer lets no markup do it: videos that play by themselves, videos
 * without controls, tables of contents, tabs and carousels. Returns what
 * undoes it, for the content's replacement or the component's end.
 */
export function enhanceRichContent(root: HTMLElement, texts: RichContentTexts): Unwire {
  const view: View | null = root.ownerDocument.defaultView;
  if (!view) {
    return NOTHING;
  }
  const videos = (selector: string) => Array.from(root.querySelectorAll<HTMLVideoElement>(selector));
  const unwire = [
    playOnScreen(videos('video.zdoc-video--autoplay'), view),
    tapToPlay(videos('video.zdoc-video--bare'), texts),
    contents(root, view),
    ...Array.from(root.querySelectorAll<HTMLElement>('.zdoc-tabs'), (group) => tabGroup(group)),
    ...Array.from(root.querySelectorAll<HTMLElement>('.zdoc-carousel'), (box) => carousel(box, texts, view)),
  ];

  return () => unwire.forEach((step) => step());
}
