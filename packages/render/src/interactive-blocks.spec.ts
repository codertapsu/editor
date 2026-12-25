import type { JSONContent } from '@tiptap/core';
import type { Mock } from 'vitest';

import type { openImageViewer } from './image-viewer.js';
import type { EnhanceRichContentOptions } from './models/enhance-options.model.js';
import type { RichContentTexts } from './models/rich-content-texts.model.js';
import { INTERACTIVE_BLOCKS } from './interactive-block-selector.js';
import { CAROUSEL_SETTLE_MS, enhanceRichContent, readerAllowsAutoplay } from './interactive-blocks.js';
import { docToDisplayHtml } from './render-rich-content.js';
import { VIETNAMESE_TEXTS } from './rich-content-texts.js';

const TEXTS: RichContentTexts = VIETNAMESE_TEXTS;
const VIDEO = 'https://cdn.example.com/v.mp4';

/** jsdom has no IntersectionObserver: this one is moved by hand. */
class FakeIntersectionObserver {
  public static last: FakeIntersectionObserver | null = null;
  public readonly targets = new Set<Element>();
  public disconnected = false;

  public constructor(
    private readonly _callback: IntersectionObserverCallback,
    public readonly options?: IntersectionObserverInit,
  ) {
    FakeIntersectionObserver.last = this;
  }

  public observe(target: Element): void {
    this.targets.add(target);
  }

  public unobserve(target: Element): void {
    this.targets.delete(target);
  }

  public disconnect(): void {
    this.disconnected = true;
    this.targets.clear();
  }

  public takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  /** `ratio` of the target on screen now; a disconnected observer hears nothing. */
  public show(target: Element, ratio: number): void {
    if (this.disconnected) {
      return;
    }
    const entry = { target, isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry;
    this._callback([entry], this as unknown as IntersectionObserver);
  }
}

/** jsdom plays no media: a video that plays and pauses as a browser's does, its events included. */
function playable(video: HTMLVideoElement): HTMLVideoElement & { play: Mock; pause: Mock } {
  let paused = true;
  Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
  const play = vi.fn(() => {
    if (paused) {
      paused = false;
      video.dispatchEvent(new Event('play'));
    }
    return Promise.resolve();
  });
  const pause = vi.fn(() => {
    if (!paused) {
      paused = true;
      video.dispatchEvent(new Event('pause'));
    }
  });
  return Object.assign(video, { play, pause });
}

/** The read view's markup for a video, as render-rich-content draws it. */
function mount(...classes: string[]) {
  const root = document.body.appendChild(document.createElement('div'));
  root.innerHTML = `<video class="${['zdoc-video', ...classes].join(' ')}" src="${VIDEO}" controls muted preload="metadata"></video>`;
  const video = playable(root.querySelector('video') as HTMLVideoElement);
  return { root, video };
}

describe('enhanceRichContent: where a video or a sound file was stopped', () => {
  const file = (name: string) => ({ type: 'file', attrs: { src: `https://cdn.example.com/${name}`, name } });
  const video = (name: string, attrs = {}) => ({
    type: 'video',
    attrs: { src: `https://cdn.example.com/${name}`, ...attrs },
  });
  const CONTENT = [
    video('film.mp4'),
    video('by-itself.mp4', { autoplay: true }),
    video('bare.mp4', { controls: false }),
    video('over-and-over.mp4', { loop: true }),
    file('talk.m4a'),
    file('table.pdf'),
  ];

  /** The content drawn anew, each player loaded; where each one is then. */
  function open(storage?: Storage) {
    const root = document.createElement('div');
    root.innerHTML = docToDisplayHtml({ type: 'doc', content: CONTENT }, 2, TEXTS);
    const players = Array.from(root.querySelectorAll<HTMLMediaElement>('video, audio'), (player) =>
      Object.defineProperties(player, {
        readyState: { value: 1 },
        duration: { value: 600 },
        currentTime: { value: 0, writable: true },
      }),
    );
    const unwire = enhanceRichContent(root, TEXTS, storage && { storage });
    const places = () =>
      Object.fromEntries(players.map(({ src, currentTime }) => [src.slice(src.lastIndexOf('/') + 1), currentTime]));

    return { players, places, unwire };
  }
  const START = { 'film.mp4': 0, 'by-itself.mp4': 0, 'bare.mp4': 0, 'over-and-over.mp4': 0, 'talk.m4a': 0 };

  beforeEach(() => window.localStorage.clear());

  it('is where it goes on: one with controls, which is played from its beginning to its end', () => {
    const first = open(window.localStorage);
    expect(first.places()).toEqual(START);
    for (const player of first.players) {
      player.currentTime = 100;
      player.dispatchEvent(new Event('pause'));
    }

    expect(open(window.localStorage).places()).toEqual({ ...START, 'film.mp4': 100, 'talk.m4a': 100 });
    // A host that lends no storage: every one starts at its beginning.
    expect(open().places()).toEqual(START);
  });

  it('is kept no more once the wiring is undone', () => {
    const { players, unwire } = open(window.localStorage);
    unwire();
    for (const player of players) {
      player.currentTime = 100;
      player.dispatchEvent(new Event('pause'));
    }
    expect(open(window.localStorage).places()).toEqual(START);
  });

  it.each([
    ['a video', [video('film.mp4')], true],
    ['a sound file', [file('talk.m4a')], true],
    ['another file', [file('table.pdf')], false],
    ['words', [{ type: 'paragraph', content: [{ type: 'text', text: 'video' }] }], false],
  ])('has the code load, or not, for %s', (_what, content, loads) => {
    const root = document.createElement('div');
    root.innerHTML = docToDisplayHtml({ type: 'doc', content }, 2, TEXTS);
    expect(root.querySelector(INTERACTIVE_BLOCKS) !== null).toBe(loads);
  });
});

describe('enhanceRichContent: videos', () => {
  // The globals each spec sets: jsdom has neither.
  const view = window as unknown as { IntersectionObserver?: unknown; matchMedia?: unknown };
  const unwire: (() => void)[] = [];
  const enhance = (root: HTMLElement) => {
    const undo = enhanceRichContent(root, TEXTS);
    unwire.push(undo);
    return undo;
  };
  /** Whether the reader asks for reduced motion, or for less data. */
  const reader = ({ reducedMotion = false, saveData }: { reducedMotion?: boolean; saveData?: boolean }) => {
    view.matchMedia = (query: string) => ({ matches: reducedMotion && query === '(prefers-reduced-motion: reduce)' });
    Object.defineProperty(window.navigator, 'connection', {
      value: saveData === undefined ? undefined : { saveData },
      configurable: true,
    });
  };

  beforeEach(() => {
    FakeIntersectionObserver.last = null;
    view.IntersectionObserver = FakeIntersectionObserver;
    reader({});
  });

  afterEach(() => {
    unwire.splice(0).forEach((undo) => undo());
    document.body.replaceChildren();
    delete view.IntersectionObserver;
    delete view.matchMedia;
    delete (window.navigator as { connection?: unknown }).connection;
  });

  describe('one that plays by itself', () => {
    it('plays muted and inline while half of it is on screen, and pauses when it leaves', () => {
      const { root, video } = mount('zdoc-video--autoplay');
      video.muted = false;
      enhance(root);
      const observer = FakeIntersectionObserver.last as FakeIntersectionObserver;

      expect(observer.options?.threshold).toBe(0.5);
      expect([...observer.targets]).toEqual([video]);
      expect(video.play).not.toHaveBeenCalled();

      observer.show(video, 0.3);
      expect(video.play).not.toHaveBeenCalled();

      observer.show(video, 0.6);
      expect(video.play).toHaveBeenCalledTimes(1);
      expect(video.muted).toBe(true);
      expect(video.playsInline).toBe(true);

      observer.show(video, 0.2);
      expect(video.pause).toHaveBeenCalledTimes(1);
      expect(video.paused).toBe(true);

      // Back on screen: it plays on.
      observer.show(video, 1);
      expect(video.play).toHaveBeenCalledTimes(2);
    });

    it('stays paused once the reader paused it, until they play it again', () => {
      const { root, video } = mount('zdoc-video--autoplay');
      enhance(root);
      const observer = FakeIntersectionObserver.last as FakeIntersectionObserver;
      observer.show(video, 1);

      video.pause();
      observer.show(video, 0);
      observer.show(video, 1);
      expect(video.play).toHaveBeenCalledTimes(1);
      expect(video.paused).toBe(true);

      // Played by the reader: it pauses off screen and plays on again.
      void video.play();
      observer.show(video, 0);
      expect(video.paused).toBe(true);
      observer.show(video, 1);
      expect(video.paused).toBe(false);
    });

    it('never plays under prefers-reduced-motion', () => {
      reader({ reducedMotion: true });
      const { root, video } = mount('zdoc-video--autoplay');
      enhance(root);

      expect(FakeIntersectionObserver.last).toBeNull();
      expect(video.play).not.toHaveBeenCalled();
      expect(readerAllowsAutoplay(window)).toBe(false);
    });

    it('never plays with the data saver on', () => {
      reader({ saveData: true });
      const { root, video } = mount('zdoc-video--autoplay');
      enhance(root);

      expect(FakeIntersectionObserver.last).toBeNull();
      expect(video.play).not.toHaveBeenCalled();
      expect(readerAllowsAutoplay(window)).toBe(false);
    });

    it('plays where the reader says neither, or nothing', () => {
      reader({ reducedMotion: false, saveData: false });
      expect(readerAllowsAutoplay(window)).toBe(true);
      reader({});
      delete view.matchMedia;
      expect(readerAllowsAutoplay(window)).toBe(true);
    });

    it('stays as drawn without IntersectionObserver', () => {
      delete view.IntersectionObserver;
      const { root, video } = mount('zdoc-video--autoplay');

      expect(() => enhance(root)).not.toThrow();
      expect(video.play).not.toHaveBeenCalled();
      expect(video.getAttribute('preload')).toBe('metadata');
      expect(video.controls).toBe(true);
    });

    it('stops watching once unwired', () => {
      const { root, video } = mount('zdoc-video--autoplay');
      const undo = enhance(root);
      const observer = FakeIntersectionObserver.last as FakeIntersectionObserver;

      undo();
      observer.show(video, 1);

      expect(observer.disconnected).toBe(true);
      expect(video.play).not.toHaveBeenCalled();
    });
  });

  describe('one without controls', () => {
    const key = (video: HTMLVideoElement, init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      video.dispatchEvent(event);
      return event;
    };

    it('becomes a button that plays or pauses it, named for what it does next', () => {
      const { root, video } = mount('zdoc-video--bare');
      enhance(root);

      expect(video.controls).toBe(false);
      expect(video.tabIndex).toBe(0);
      expect(video.getAttribute('role')).toBe('button');
      expect(video.getAttribute('aria-label')).toBe('Phát video');

      video.click();
      expect(video.play).toHaveBeenCalledTimes(1);
      expect(video.playsInline).toBe(true);
      expect(video.getAttribute('aria-label')).toBe('Tạm dừng video');

      expect(key(video, { key: 'Enter' }).defaultPrevented).toBe(true);
      expect(video.paused).toBe(true);
      expect(video.getAttribute('aria-label')).toBe('Phát video');

      expect(key(video, { key: ' ' }).defaultPrevented).toBe(true);
      expect(video.paused).toBe(false);
      // A held key toggles once.
      key(video, { key: ' ', repeat: true });
      expect(video.paused).toBe(false);
      // Other keys are the page's.
      expect(key(video, { key: 'Tab' }).defaultPrevented).toBe(false);
    });

    it('keeps its controls in the markup, for a page without script', () => {
      const { video } = mount('zdoc-video--bare');

      expect(video.controls).toBe(true);
    });

    it('leaves its controls alone where it has them', () => {
      const { root, video } = mount('zdoc-video--autoplay');
      enhance(root);

      expect(video.controls).toBe(true);
      expect(video.hasAttribute('role')).toBe(false);
    });

    it('plays by itself too, and stays paused once tapped to pause', () => {
      const { root, video } = mount('zdoc-video--autoplay', 'zdoc-video--bare');
      enhance(root);
      const observer = FakeIntersectionObserver.last as FakeIntersectionObserver;
      observer.show(video, 1);
      expect(video.getAttribute('aria-label')).toBe('Tạm dừng video');

      video.click();
      observer.show(video, 0);
      observer.show(video, 1);

      expect(video.paused).toBe(true);
      expect(video.getAttribute('aria-label')).toBe('Phát video');
    });

    it('does nothing on a tap once unwired', () => {
      const { root, video } = mount('zdoc-video--bare');
      enhance(root)();

      video.click();

      expect(video.play).not.toHaveBeenCalled();
    });
  });
});

describe('enhanceRichContent: tables of contents', () => {
  const view = window as unknown as { matchMedia?: unknown };
  const proto = Element.prototype as { scrollIntoView?: unknown };
  const unwire: (() => void)[] = [];
  let scrolls: { element: Element; options: unknown }[];

  const text = (value: string): JSONContent => ({ type: 'text', text: value });
  const heading = (level: number, value: string): JSONContent => ({
    type: 'heading',
    attrs: { level },
    content: [text(value)],
  });
  /** A table of contents over a heading, and one in a folded section: the read view's markup. */
  const mount = () => {
    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = docToDisplayHtml(
      {
        type: 'doc',
        content: [
          { type: 'tableOfContents', attrs: { numbered: true } },
          heading(1, 'Mở đầu'),
          {
            type: 'details',
            content: [
              { type: 'detailsSummary', content: [text('Thêm')] },
              { type: 'detailsContent', content: [heading(2, 'Trong mục')] },
            ],
          },
        ],
      },
      2,
      TEXTS,
    );
    return root;
  };
  const enhance = (root: HTMLElement) => {
    const undo = enhanceRichContent(root, TEXTS);
    unwire.push(undo);
    return undo;
  };
  const entries = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('.zdoc-toc__entry'));

  beforeEach(() => {
    scrolls = [];
    // jsdom does not scroll.
    proto.scrollIntoView = function (this: Element, options: unknown) {
      scrolls.push({ element: this, options });
    };
  });

  afterEach(() => {
    unwire.splice(0).forEach((undo) => undo());
    document.body.replaceChildren();
    delete proto.scrollIntoView;
    delete view.matchMedia;
  });

  it('leaves the entries as text until wired', () => {
    const root = mount();

    expect(entries(root).map((entry) => entry.tagName)).toEqual(['SPAN', 'SPAN']);
  });

  it('makes each entry a button that scrolls to its heading and focuses it', () => {
    const root = mount();
    enhance(root);
    const [first] = entries(root);

    expect(entries(root).map((entry) => [entry.tagName, entry.getAttribute('type'), entry.textContent])).toEqual([
      ['BUTTON', 'button', 'Mở đầu'],
      ['BUTTON', 'button', 'Trong mục'],
    ]);
    expect(first.classList).toContain('zdoc-toc-to-0');

    first.click();

    const target = root.querySelector('h1') as HTMLElement;
    expect(document.activeElement).toBe(target);
    expect(target.getAttribute('tabindex')).toBe('-1');
    expect(scrolls).toEqual([{ element: target, options: { behavior: 'smooth', block: 'start' } }]);
  });

  it('opens the folded section its heading is in first', () => {
    const root = mount();
    enhance(root);
    const section = root.querySelector('details') as HTMLDetailsElement;
    expect(section.open).toBe(false);

    entries(root)[1].click();

    expect(section.open).toBe(true);
    expect(document.activeElement).toBe(root.querySelector('h2'));
  });

  it('scrolls without gliding under prefers-reduced-motion', () => {
    view.matchMedia = (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' });
    const root = mount();
    enhance(root);

    entries(root)[0].click();

    expect(scrolls[0].options).toEqual({ behavior: 'auto', block: 'start' });
  });

  it('keeps its buttons when wired again (another language), and does nothing once unwired', () => {
    const root = mount();
    enhance(root)();

    entries(root)[0].click();
    expect(scrolls).toEqual([]);

    enhance(root);
    expect(entries(root).map((entry) => entry.tagName)).toEqual(['BUTTON', 'BUTTON']);
    entries(root)[0].click();
    expect(scrolls).toHaveLength(1);
  });
});

describe('enhanceRichContent: tabs and carousels', () => {
  const view = window as unknown as { matchMedia?: unknown };
  const proto = Element.prototype as { scrollIntoView?: unknown };
  const unwire: (() => void)[] = [];

  const text = (value: string): JSONContent => ({ type: 'text', text: value });
  const paragraph = (value: string): JSONContent => ({ type: 'paragraph', content: [text(value)] });
  const tab = (title: string, ...body: JSONContent[]): JSONContent => ({
    type: 'tab',
    content: [{ type: 'tabTitle', content: [text(title)] }, ...body],
  });
  /** The read view's markup for `content`, drawn as schema 2, on the page. */
  const mount = (...content: JSONContent[]) => {
    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = docToDisplayHtml({ type: 'doc', content }, 2, TEXTS);
    return root;
  };
  const enhance = (root: HTMLElement) => {
    const undo = enhanceRichContent(root, TEXTS);
    unwire.push(undo);
    return undo;
  };
  const key = (target: Element, name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  afterEach(() => {
    unwire.splice(0).forEach((undo) => undo());
    document.body.replaceChildren();
    delete view.matchMedia;
    delete proto.scrollIntoView;
    vi.useRealTimers();
  });

  describe('tabs', () => {
    const THREE = [
      tab('Một', paragraph('Trong một')),
      tab('Hai', paragraph('Trong hai')),
      tab('Ba', paragraph('Trong ba')),
    ];
    const tabsOf = (root: Element) => Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]'));
    const panelsOf = (root: Element) => Array.from(root.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
    const shown = (root: Element) => panelsOf(root).map((panel) => !panel.hidden);

    it('read as each title over its panel until wired', () => {
      const root = mount({ type: 'tabs', content: THREE });

      expect(tabsOf(root)).toEqual([]);
      expect(Array.from(root.querySelectorAll('.zdoc-tab__title'), (title) => title.textContent)).toEqual([
        'Một',
        'Hai',
        'Ba',
      ]);
    });

    it('become a row of tabs over the first panel, each tab and panel naming the other', () => {
      const root = mount({ type: 'tabs', content: THREE });
      enhance(root);
      const tabs = tabsOf(root);
      const panels = panelsOf(root);

      expect(root.querySelector('.zdoc-tabs')?.firstElementChild?.getAttribute('role')).toBe('tablist');
      expect(tabs.map((each) => [each.tagName, each.getAttribute('type'), each.textContent])).toEqual([
        ['BUTTON', 'button', 'Một'],
        ['BUTTON', 'button', 'Hai'],
        ['BUTTON', 'button', 'Ba'],
      ]);
      tabs.forEach((each, index) => {
        expect(each.getAttribute('aria-controls')).toBe(panels[index].id);
        expect(panels[index].getAttribute('aria-labelledby')).toBe(each.id);
        expect(panels[index].tabIndex).toBe(0);
      });
      expect(new Set([...tabs, ...panels].map((each) => each.id)).size).toBe(6);
      expect(tabs.map((each) => [each.getAttribute('aria-selected'), each.tabIndex])).toEqual([
        ['true', 0],
        ['false', -1],
        ['false', -1],
      ]);
      expect(shown(root)).toEqual([true, false, false]);
    });

    it('show the panel of a tab pressed', () => {
      const root = mount({ type: 'tabs', content: THREE });
      enhance(root);

      tabsOf(root)[1].click();

      expect(shown(root)).toEqual([false, true, false]);
      expect(tabsOf(root).map((each) => each.tabIndex)).toEqual([-1, 0, -1]);
    });

    it('move along the row with the arrows, round from end to end, and to either end with Home and End', () => {
      const root = mount({ type: 'tabs', content: THREE });
      enhance(root);
      const tabs = tabsOf(root);

      expect(key(tabs[0], 'ArrowLeft').defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(tabs[2]);
      expect(shown(root)).toEqual([false, false, true]);

      key(tabs[2], 'ArrowRight');
      expect(document.activeElement).toBe(tabs[0]);
      key(tabs[0], 'ArrowRight');
      expect(document.activeElement).toBe(tabs[1]);
      key(tabs[1], 'End');
      expect(document.activeElement).toBe(tabs[2]);
      key(tabs[2], 'Home');
      expect(document.activeElement).toBe(tabs[0]);
      expect(shown(root)).toEqual([true, false, false]);

      // Other keys are the page's.
      expect(key(tabs[0], 'ArrowDown').defaultPrevented).toBe(false);
      expect(key(tabs[0], 'Tab').defaultPrevented).toBe(false);
    });

    it('behave the same in a code group', () => {
      const code = (value: string): JSONContent => ({ type: 'codeBlock', content: [text(value)] });
      const root = mount({ type: 'tabs', content: [tab('a.ts', code('a;')), tab('b.ts', code('b;'))] });
      enhance(root);

      expect(root.querySelector('.zdoc-tabs')?.classList).toContain('zdoc-tabs--code');
      key(tabsOf(root)[0], 'ArrowRight');
      expect(shown(root)).toEqual([false, true]);
    });

    it('keep the tab shown, and one row, when wired again', () => {
      const root = mount({ type: 'tabs', content: THREE }, { type: 'tabs', content: THREE.slice(0, 2) });
      const undo = enhance(root);
      tabsOf(root)[2].click();
      undo();
      enhance(root);

      expect(root.querySelectorAll('[role="tablist"]')).toHaveLength(2);
      expect(new Set(tabsOf(root).map((each) => each.id)).size).toBe(5);
      expect(shown(root.querySelector('.zdoc-tabs') as Element)).toEqual([false, false, true]);
    });

    it("show a heading's tab first when a table of contents goes to it", () => {
      proto.scrollIntoView = () => undefined;
      const root = mount(
        { type: 'tableOfContents' },
        {
          type: 'tabs',
          content: [
            tab('Một', paragraph('Trong một')),
            tab('Hai', { type: 'heading', attrs: { level: 2 }, content: [text('Đích')] }),
          ],
        },
      );
      enhance(root);

      (root.querySelector('button.zdoc-toc__entry') as HTMLElement).click();

      expect(shown(root)).toEqual([false, true]);
      expect(document.activeElement).toBe(root.querySelector('h2'));
    });
  });

  describe('a carousel', () => {
    const WIDTH = 300;
    const slides = (count: number): JSONContent[] =>
      Array.from({ length: count }, (_, index) => paragraph(`Trang ${index + 1}`));
    /** A carousel of `count` slides, its strip WIDTH wide, scrolled by hand (jsdom lays nothing out). */
    const carousel = (count: number) => {
      const root = mount({ type: 'carousel', content: slides(count) });
      const track = root.querySelector('.zdoc-carousel__track') as HTMLElement;
      let left = 0;
      Object.defineProperty(track, 'clientWidth', { value: WIDTH, configurable: true });
      Object.defineProperty(track, 'scrollLeft', {
        get: () => left,
        set: (value: number) => (left = value),
        configurable: true,
      });
      const scrollTo = vi.fn();
      track.scrollTo = scrollTo;
      const swipeTo = (index: number) => {
        left = index * WIDTH;
        track.dispatchEvent(new Event('scroll'));
      };
      return { root, track, scrollTo, swipeTo };
    };
    const controls = (root: Element) => {
      const [previous, next] = Array.from(root.querySelectorAll<HTMLElement>('.zdoc-carousel__button'));
      const count = root.querySelector('.zdoc-carousel__count') as HTMLElement;
      return {
        previous,
        next,
        count,
        seen: () => count.querySelector('[aria-hidden="true"]')?.textContent,
        heard: () => count.querySelector('.zdoc-visually-hidden')?.textContent,
      };
    };

    it('says what it and its slides are', () => {
      const { root } = carousel(3);
      enhance(root);
      const box = root.querySelector('.zdoc-carousel') as HTMLElement;
      const all = Array.from(root.querySelectorAll('.zdoc-carousel__slide'));

      expect([box.getAttribute('role'), box.getAttribute('aria-roledescription')]).toEqual(['group', 'bộ trượt ảnh']);
      expect(
        all.map((slide) => [
          slide.getAttribute('role'),
          slide.getAttribute('aria-roledescription'),
          slide.getAttribute('aria-label'),
        ]),
      ).toEqual([
        ['group', 'trang chiếu', '1 trên 3'],
        ['group', 'trang chiếu', '2 trên 3'],
        ['group', 'trang chiếu', '3 trên 3'],
      ]);
    });

    it('has named 44 px buttons to the slide before and after, and a count read out politely', () => {
      const { root } = carousel(3);
      enhance(root);
      const { previous, next, count, seen, heard } = controls(root);

      expect([previous.getAttribute('aria-label'), next.getAttribute('aria-label')]).toEqual([
        'Trang chiếu trước',
        'Trang chiếu sau',
      ]);
      expect([previous.getAttribute('type'), previous.querySelector('[aria-hidden="true"]')?.className]).toEqual([
        'button',
        'zdoc-icon zdoc-icon--chevron-left',
      ]);
      expect(next.querySelector('[aria-hidden="true"]')?.className).toBe('zdoc-icon zdoc-icon--chevron-right');
      expect(count.getAttribute('aria-live')).toBe('polite');
      expect([seen(), heard()]).toEqual(['1 / 3', 'Trang chiếu 1 trên 3']);
      // At the first slide, "before" says it does nothing, and keeps focus.
      expect(previous.getAttribute('aria-disabled')).toBe('true');
      expect(previous.hasAttribute('disabled')).toBe(false);
      expect(next.getAttribute('aria-disabled')).toBe('false');
    });

    it('goes to the slide after and before with its buttons, gliding, and says which', () => {
      const { root, scrollTo } = carousel(3);
      enhance(root);
      const { previous, next, seen, heard } = controls(root);

      next.click();
      expect(scrollTo).toHaveBeenLastCalledWith({ left: WIDTH, behavior: 'smooth' });
      expect([seen(), heard()]).toEqual(['2 / 3', 'Trang chiếu 2 trên 3']);

      next.click();
      expect(next.getAttribute('aria-disabled')).toBe('true');
      next.click();
      expect(scrollTo).toHaveBeenCalledTimes(2);
      expect(seen()).toBe('3 / 3');

      previous.click();
      expect(scrollTo).toHaveBeenLastCalledWith({ left: WIDTH, behavior: 'smooth' });
      expect(seen()).toBe('2 / 3');
    });

    it('jumps without gliding under prefers-reduced-motion', () => {
      view.matchMedia = (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' });
      const { root, scrollTo } = carousel(2);
      enhance(root);

      controls(root).next.click();

      expect(scrollTo).toHaveBeenLastCalledWith({ left: WIDTH, behavior: 'auto' });
    });

    it('counts a swipe once the strip rests', () => {
      vi.useFakeTimers();
      const { root, swipeTo } = carousel(3);
      enhance(root);
      const { seen, heard, previous } = controls(root);

      swipeTo(2);
      expect(seen()).toBe('1 / 3');
      vi.advanceTimersByTime(CAROUSEL_SETTLE_MS);

      expect([seen(), heard()]).toEqual(['3 / 3', 'Trang chiếu 3 trên 3']);
      expect(previous.getAttribute('aria-disabled')).toBe('false');
    });

    it('never moves by itself', () => {
      vi.useFakeTimers();
      const { root, scrollTo } = carousel(3);
      enhance(root);

      vi.advanceTimersByTime(60_000);

      expect(scrollTo).not.toHaveBeenCalled();
      expect(controls(root).seen()).toBe('1 / 3');
    });

    it('has no buttons for one slide', () => {
      const { root } = carousel(1);
      enhance(root);

      expect(root.querySelector('.zdoc-carousel__controls')).toBeNull();
      expect(root.querySelector('.zdoc-carousel__slide')?.getAttribute('aria-label')).toBe('1 trên 1');
    });

    it('has one set of buttons when wired again, and none heard once unwired', () => {
      const { root, scrollTo } = carousel(3);
      enhance(root)();
      controls(root).next.click();
      expect(scrollTo).not.toHaveBeenCalled();

      enhance(root);
      expect(root.querySelectorAll('.zdoc-carousel__controls')).toHaveLength(1);
      controls(root).next.click();
      expect(scrollTo).toHaveBeenCalledTimes(1);
    });
  });
});

describe('enhanceRichContent: pictures', () => {
  const unwire: (() => void)[] = [];
  const IMAGE = (name: string) => `https://cdn.example.com/${name}.png`;
  const image = (name: string, alt: string): JSONContent => ({ type: 'image', attrs: { src: IMAGE(name), alt } });
  /** The read view's markup for `content`, drawn as schema 2, on the page. */
  const mount = (...content: JSONContent[]) => {
    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = docToDisplayHtml({ type: 'doc', content }, 2, TEXTS);
    return root;
  };
  /** Wired as a test wants it: without the viewer's history entry unless it asks for one. */
  const enhance = (root: HTMLElement, options: EnhanceRichContentOptions = { viewerHistory: false }) => {
    const undo = enhanceRichContent(root, TEXTS, options);
    unwire.push(undo);
    return undo;
  };
  const pictures = (root: Element) => Array.from(root.querySelectorAll<HTMLImageElement>('img.zdoc-image'));
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const shown = () => ({
    count: document.querySelector('.zdoc-viewer__count')?.textContent,
    alt: document.querySelector<HTMLImageElement>('.zdoc-viewer__image')?.alt,
  });
  /** The viewer, once its module has loaded (a dynamic import, a few ticks away). */
  const opened = () =>
    vi.waitFor(() => {
      const found = dialog();
      if (!found) {
        throw new Error('no viewer yet');
      }
      return found;
    });
  /** Long enough for the viewer's module, once loaded, to have opened it. */
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
  const key = (target: Element, type: 'keydown' | 'keyup', name: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const close = () => key(dialog() as HTMLElement, 'keydown', 'Escape');

  afterEach(() => {
    unwire.splice(0).forEach((undo) => undo());
    document.body.replaceChildren();
  });

  it('loads the picture viewer only when a picture is first opened', async () => {
    // A fresh module, whose memo of the viewer is empty, and a count of the viewer's loads.
    vi.resetModules();
    const loads = { count: 0 };
    vi.doMock('./image-viewer.js', (importOriginal) => {
      loads.count += 1;
      return importOriginal();
    });
    try {
      const fresh = await import('./interactive-blocks.js');
      const root = mount(image('a', 'Núi'));
      unwire.push(fresh.enhanceRichContent(root, TEXTS, { viewerHistory: false }));
      await settled();
      expect(loads.count).toBe(0);

      pictures(root)[0].click();
      await opened();
      expect(loads.count).toBe(1);
      close();
      pictures(root)[0].click();
      await opened();
      expect(loads.count).toBe(1);
    } finally {
      vi.doUnmock('./image-viewer.js');
    }
  });

  it('asks for the picture viewer again after a load that failed', async () => {
    vi.resetModules();
    const loads = { count: 0 };
    vi.doMock('./image-viewer.js', (importOriginal) => {
      loads.count += 1;
      if (loads.count === 1) {
        // Offline, say: the chunk never came.
        throw new Error('offline');
      }
      return importOriginal();
    });
    try {
      const fresh = await import('./interactive-blocks.js');
      const root = mount(image('a', 'Núi'));
      unwire.push(fresh.enhanceRichContent(root, TEXTS, { viewerHistory: false }));

      pictures(root)[0].click();
      await settled();
      expect([loads.count, dialog()]).toEqual([1, null]);

      pictures(root)[0].click();
      await opened();
      expect(loads.count).toBe(2);
    } finally {
      vi.doUnmock('./image-viewer.js');
    }
  });

  it('opens one viewer for presses that come while it loads', async () => {
    vi.resetModules();
    const opens = { count: 0 };
    vi.doMock('./image-viewer.js', async (importOriginal) => {
      const original = await importOriginal<{ openImageViewer: typeof openImageViewer }>();
      return {
        ...original,
        openImageViewer: (...args: Parameters<typeof openImageViewer>) => {
          opens.count += 1;
          return original.openImageViewer(...args);
        },
      };
    });
    try {
      const fresh = await import('./interactive-blocks.js');
      const root = mount(image('a', 'Núi'), image('b', 'Hồ'));
      unwire.push(fresh.enhanceRichContent(root, TEXTS, { viewerHistory: false }));

      pictures(root)[0].click();
      pictures(root)[1].click();
      await opened();
      await settled();
      expect([opens.count, shown().count]).toEqual([1, 'Ảnh 1 trên 2']);
    } finally {
      vi.doUnmock('./image-viewer.js');
    }
  });

  it('makes each picture a button that opens a dialog, named by its description, or by its place without one', () => {
    const root = mount(image('a', 'Núi'), image('b', ''));
    enhance(root);
    const [first, second] = pictures(root);

    expect(
      [first, second].map((picture) => [
        picture.tabIndex,
        picture.getAttribute('role'),
        picture.getAttribute('aria-haspopup'),
        picture.getAttribute('aria-label'),
      ]),
    ).toEqual([
      [0, 'button', 'dialog', null],
      [0, 'button', 'dialog', 'Ảnh 2 trên 2'],
    ]);
  });

  it('opens on a click, on Enter, and on Space as it comes up, giving focus back to the picture', async () => {
    const root = mount(image('a', 'Núi'), image('b', 'Hồ'));
    enhance(root);
    const [first, second] = pictures(root);

    second.click();
    await opened();
    expect(shown()).toEqual({ count: 'Ảnh 2 trên 2', alt: 'Hồ' });
    close();
    expect([dialog(), document.activeElement]).toEqual([null, second]);

    expect(key(first, 'keydown', 'Enter').defaultPrevented).toBe(true);
    await opened();
    expect(shown().count).toBe('Ảnh 1 trên 2');
    close();

    // Held down, Enter repeats: no second viewer.
    key(first, 'keydown', 'Enter', { repeat: true });
    // Space scrolls nothing, and opens as it comes up.
    expect(key(first, 'keydown', ' ').defaultPrevented).toBe(true);
    await settled();
    expect(dialog()).toBeNull();
    key(first, 'keyup', ' ');
    await opened();
    expect(shown().count).toBe('Ảnh 1 trên 2');
    close();
    expect(document.activeElement).toBe(first);
  });

  it("shows every picture of the content in order, a carousel's slides among them", async () => {
    const root = mount(
      image('a', 'Một'),
      { type: 'carousel', content: [image('b', 'Hai'), image('c', 'Ba')] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Chữ' }] },
      image('d', 'Bốn'),
    );
    enhance(root);

    pictures(root)[2].click();
    await opened();
    expect(shown()).toEqual({ count: 'Ảnh 3 trên 4', alt: 'Ba' });
    const next = document.querySelector<HTMLElement>('.zdoc-viewer__button--next') as HTMLElement;
    const previous = document.querySelector<HTMLElement>('.zdoc-viewer__button--previous') as HTMLElement;
    next.click();
    expect(shown()).toEqual({ count: 'Ảnh 4 trên 4', alt: 'Bốn' });
    previous.click();
    previous.click();
    previous.click();
    expect(shown()).toEqual({ count: 'Ảnh 1 trên 4', alt: 'Một' });
  });

  it('opens nothing at the end of a swipe, whose click it leaves alone: its pointer moved, or its carousel scrolled', async () => {
    const root = mount({ type: 'carousel', content: [image('a', 'Một'), image('b', 'Hai')] });
    enhance(root);
    const track = root.querySelector('.zdoc-carousel__track') as HTMLElement;
    let left = 0;
    Object.defineProperty(track, 'scrollLeft', { get: () => left, configurable: true });
    const [slide] = pictures(root);
    const press = (from: number, to: number, scroll = 0) => {
      slide.dispatchEvent(new PointerEvent('pointerdown', { clientX: from, clientY: 50, bubbles: true }));
      left += scroll;
      const click = new MouseEvent('click', { clientX: to, clientY: 50, bubbles: true, cancelable: true });
      slide.dispatchEvent(click);
      return click;
    };

    // A swipe's click goes on as it came: the page may act on it.
    expect(press(100, 100, 300).defaultPrevented).toBe(false);
    expect(press(100, 160).defaultPrevented).toBe(false);
    await settled();
    expect(dialog()).toBeNull();

    // A tap opens the viewer, and its click says it was handled, for a page's own click handler.
    expect(press(100, 104).defaultPrevented).toBe(true);
    await opened();
    expect(shown().count).toBe('Ảnh 1 trên 2');
  });

  it("adds the viewer's history entry, unless asked not to", async () => {
    const length = history.length;
    const quiet = mount(image('a', 'Một'));
    enhance(quiet);
    pictures(quiet)[0].click();
    await opened();
    expect(history.length).toBe(length);
    close();

    const root = mount(image('b', 'Hai'));
    enhance(root, {});
    pictures(root)[0].click();
    await opened();
    expect(history.length).toBe(length + 1);
    const back = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    close();
    await back;
  });

  it('leaves its pictures plain once unwired, closing the viewer open', async () => {
    const root = mount(image('a', 'Một'), image('b', ''));
    const undo = enhance(root);
    pictures(root)[1].click();
    await opened();

    undo();

    expect(dialog()).toBeNull();
    expect(pictures(root).map((picture) => picture.outerHTML)).toEqual([
      `<img class="zdoc-image" src="${IMAGE('a')}" alt="Một">`,
      `<img class="zdoc-image" src="${IMAGE('b')}" alt="">`,
    ]);
    pictures(root)[0].click();
    await settled();
    expect(dialog()).toBeNull();
  });
});

describe('enhanceRichContent: chips', () => {
  const chips: JSONContent = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'mention', attrs: { kind: 'task', id: 't1', label: 'Stored' } },
          { type: 'mention', attrs: { kind: 'date', id: '2026-12-25', label: 'Fri 25 Dec 2026' } },
        ],
      },
    ],
  };
  const resolve = vi.fn(() => Promise.resolve({ t1: { access: true, label: 'Now' } }));
  let root: HTMLElement;

  const labels = () => [...root.querySelectorAll('.zdoc-mention')].map((chip) => chip.textContent);
  const wire = async (options?: EnhanceRichContentOptions) => {
    const unwire = enhanceRichContent(root, TEXTS, options);
    await new Promise((resolved) => setTimeout(resolved, 50));

    return unwire;
  };

  beforeEach(() => {
    resolve.mockClear();
    root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = docToDisplayHtml(chips);
  });
  afterEach(() => root.remove());

  it('are among what the chunk is loaded for', () => {
    expect(root.querySelector(INTERACTIVE_BLOCKS)).not.toBeNull();
    root.innerHTML = docToDisplayHtml({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'mai', label: 'Mai' } }] }],
    });
    expect(root.querySelector(INTERACTIVE_BLOCKS)).toBeNull();
  });

  it('say what they point at now where the page lends what knows it, and a day in the language it tells', async () => {
    await wire({ references: { task: { resolve } } });
    expect(labels()).toEqual(['Now', 'Fri 25 Dec 2026']);

    root.innerHTML = docToDisplayHtml(chips);
    await wire({ locale: 'vi' });
    expect(labels()[0]).toBe('Stored');
    expect(labels()[1]).not.toBe('Fri 25 Dec 2026');
  });

  it('stay as they were stored on a page that lends nothing, and once it is unwired while their code loads', async () => {
    await wire();
    expect(labels()).toEqual(['Stored', 'Fri 25 Dec 2026']);
    expect(root.querySelector('.zdoc-mention__label')).toBeNull();

    enhanceRichContent(root, TEXTS, { references: { task: { resolve } } })();
    await new Promise((resolved) => setTimeout(resolved, 50));
    expect(labels()).toEqual(['Stored', 'Fri 25 Dec 2026']);
    expect(resolve).not.toHaveBeenCalled();
  });
});
