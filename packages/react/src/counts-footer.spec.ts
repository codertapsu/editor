import { docStats, type TextStats, textStats } from '@codertapsu/editor-core';
import type { Editor, JSONContent } from '@tiptap/core';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { CountsFooter, SAID_FOR_MS } from './counts-footer.js';
import { COUNTS_DELAY_MS } from './editor/counts.js';
import { writeDraft } from './editor/drafts.js';
import type { EditorCounts } from './models/editor-counts.model.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { EditorStorage } from './models/editor-storage.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';
import { interpolate } from './rich-editor-i18n.js';

// The counts are editor-core's, a text block at a time: this spy only tells when one is counted.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, textStats: vi.fn(core.textStats) };
});

/**
 * The limit's counter's chunk as a browser fetches it: how often it was
 * asked for, held back while a test wants it on its way, and failing as
 * often as a test says, as offline. Once loaded it stays loaded (a module).
 */
const limitChunk = vi.hoisted(() => ({
  asked: 0,
  failures: 0,
  held: null as Promise<void> | null,
  release: () => undefined,
}));

vi.mock('./counts-limit.js', async (importOriginal) => {
  limitChunk.asked += 1;
  await limitChunk.held;
  if (limitChunk.failures > 0) {
    limitChunk.failures -= 1;
    throw new TypeError('Failed to fetch dynamically imported module');
  }

  return importOriginal();
});

/** Waits on real timers: React schedules its commits, and the counts their wait. */
async function until(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const counted = () => vi.mocked(textStats).mock.calls.length;

function hold(): void {
  limitChunk.held = new Promise<void>((resolve) => {
    limitChunk.release = () => {
      limitChunk.held = null;
      resolve();
    };
  });
}
const VIETNAMESE: EditorHost = { i18n: { locale: () => 'vi', subscribe: () => () => undefined } };

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: (string | JSONContent)[]): JSONContent =>
  content.length === 0
    ? { type: 'paragraph' }
    : { type: 'paragraph', content: content.map((part) => (typeof part === 'string' ? text(part) : part)) };
const image: JSONContent = { type: 'image', attrs: { src: 'https://example.com/a.png', alt: 'A picture' } };
const tab = (title: string, ...panel: JSONContent[]): JSONContent => ({
  type: 'tab',
  content: [{ type: 'tabTitle', content: [text(title)] }, ...panel],
});

describe('counts under the text', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    vi.mocked(textStats).mockClear();
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
  });

  const mount = async (props: RichEditorProps) => {
    mounted = mountEditor(element, props);
    await until(() => mounted?.handle != null);

    return mounted.handle!;
  };
  const tiptap = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  // At the end of the last paragraph, as typing there would.
  const type = (text: string) => tiptap().commands.insertContentAt(tiptap().state.doc.content.size - 1, text);
  const line = () => element.querySelector('.zre-counts__line')?.textContent ?? null;
  const counter = () => element.querySelector('.zre-counts__limit');
  // What the counter shows, and what a screen reader reads of it.
  const shown = () => counter()?.querySelector('[aria-hidden="true"]')?.textContent ?? null;
  const read = () => counter()?.querySelector('.zre-visually-hidden')?.textContent ?? null;
  // A polite live region: it waits for a pause, never interrupts.
  const spoken = () => element.querySelector('.zre-counts [aria-live="polite"]')?.textContent ?? null;

  it("shows a note's words, characters and reading time inside its frame, quietly", async () => {
    await mount({ defaultValue: '<p>Một hai ba</p><p>bốn</p>' });
    await until(() => line() !== null);

    expect(line()).toBe('4 words · 14 characters · 1 min read');
    const footer = element.querySelector('.zre-counts')!;
    // Right after the frame, which makes room for it at its foot.
    expect(footer.previousElementSibling?.classList.contains('zre__content')).toBe(true);
    expect(footer.classList.contains('zre-counts--shown')).toBe(true);
    // Read on demand, never announced.
    expect(footer.querySelector('[aria-live], [role="status"]')).toBeNull();
    expect(footer.closest('[aria-live]')).toBeNull();
    // With the line there, More options offers a mouse no Info.
    element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="More options"]')!.click();
    await until(() => document.querySelector('[data-item]') !== null);
    expect(document.querySelector('[data-item="info"]')).toBeNull();
  });

  it('follows typing once the delay is over, never on a selection move', async () => {
    await mount({ defaultValue: '<p>Một hai</p>' });
    await until(() => line() !== null);
    const before = counted();

    // A selection moving about counts nothing.
    tiptap().commands.setTextSelection(2);
    tiptap().commands.setTextSelection({ from: 1, to: 4 });
    tiptap().commands.selectAll();
    await pause(COUNTS_DELAY_MS * 2);
    expect(counted()).toBe(before);

    type(' ba');
    type(' bốn');
    expect(line()).toBe('2 words · 7 characters · 1 min read');
    await until(() => line() === '4 words · 14 characters · 1 min read');
    // One count for both changes.
    expect(counted()).toBe(before + 1);
  });

  it('writes the numbers as the editor’s language does, with one of each said as one', async () => {
    const long = Array.from({ length: 600 }, () => 'a').join(' ');
    await mount({ defaultValue: `<p>${long}</p>` });
    await until(() => line() !== null);
    expect(line()).toBe('600 words · 1,199 characters · 3 min read');

    tiptap().commands.setContent('<p>A</p>');
    await until(() => line() === '1 word · 1 character · 1 min read');
    tiptap().commands.clearContent();
    await until(() => line() === '0 words · 0 characters · Under a minute');
  });

  it('says it in Vietnamese for a Vietnamese reader', async () => {
    const long = Array.from({ length: 600 }, () => 'a').join(' ');
    await mount({ defaultValue: `<p>${long}</p>`, host: VIETNAMESE });
    await until(() => line() !== null);
    expect(line()).toBe('600 từ · 1.199 ký tự · 3 phút đọc');

    tiptap().commands.clearContent();
    await until(() => line() === '0 từ · 0 ký tự · Dưới 1 phút đọc');
  });

  it('counts nothing on a comment or a description', async () => {
    for (const profile of ['comment', 'description'] as const) {
      const handle = await mount({ defaultValue: '<p>Một hai</p>', profile });
      type(' ba');
      await pause(COUNTS_DELAY_MS * 2);

      expect(element.querySelector('.zre-counts')).toBeNull();
      expect(counted()).toBe(0);
      // Asked for, the count is there all the same.
      expect(handle.characterCount()).toBe(10);
      mounted?.destroy();
      vi.mocked(textStats).mockClear();
    }
  });

  // The first test to need the counter's code: none of those before it asked for it.
  it("loads the limit's counter as the editor opens past 60% of the limit, a draft that comes back too", async () => {
    const items = new Map<string, string>();
    const storage: EditorStorage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, String(value));
      },
      removeItem: (key) => {
        items.delete(key);
      },
    };
    // Opened at half the limit: nothing asked for.
    await mount({ profile: 'comment', characterLimit: 10, defaultValue: '<p>abcde</p>' });
    await pause(COUNTS_DELAY_MS * 2);
    expect(limitChunk.asked).toBe(0);
    mounted?.destroy();

    // Opened at 70%: asked for as it opens, nothing typed; offline, so nothing shows.
    limitChunk.failures = 1;
    await mount({ profile: 'comment', characterLimit: 10, defaultValue: '<p>abcdefg</p>' });
    await until(() => limitChunk.asked === 1);
    await pause(50);
    expect(counter()).toBeNull();
    mounted?.destroy();

    // A draft at 90% comes back as the next one opens: asked for again,
    // drawn as soon as it comes, and nothing said of it.
    writeDraft(storage, 'reply', { type: 'doc', content: [p('abcdefghi')] }, { now: Date.now(), ttlDays: 7 });
    hold();
    await mount({ profile: 'comment', characterLimit: 10, host: { storage }, draft: { key: 'reply' } });
    await until(() => limitChunk.asked === 2);
    expect(counter()).toBeNull();
    expect(element.querySelector('.zre-counts--shown')).not.toBeNull();
    limitChunk.release();
    await until(() => shown() === '9/10');
    await pause(COUNTS_DELAY_MS + 50);
    expect(spoken()).toBe('');
  });

  it('shows a soft limit from 80% of it, and how far over it the text went', async () => {
    const handle = await mount({ profile: 'comment', characterLimit: 10 });
    type('abcdefg');
    await pause(COUNTS_DELAY_MS * 2);
    // Under 80%: nothing shows, and the frame keeps its size.
    expect(counter()).toBeNull();
    expect(element.querySelector('.zre-counts--shown')).toBeNull();

    type('h');
    await until(() => shown() === '8/10');
    expect(read()).toBe('8 of 10 characters');
    expect(counter()?.classList.contains('zre-counts__limit--over')).toBe(false);
    expect(element.querySelector('.zre-counts--shown')).not.toBeNull();
    expect(element.querySelector('.zre-counts__line')).toBeNull();

    // At the limit is not over it.
    type('ij');
    await until(() => shown() === '10/10');
    expect(counter()?.classList.contains('zre-counts__limit--over')).toBe(false);

    type('k');
    await until(() => counter()?.classList.contains('zre-counts__limit--over') === true);
    expect(shown()).toBe('−1');
    expect(read()).toBe('1 character over the limit');

    // Soft: what goes over is kept, and the host reads the count.
    type('lm');
    await until(() => shown() === '−3');
    expect(read()).toBe('3 characters over the limit');
    expect(tiptap().getText()).toBe('abcdefghijklm');
    expect(handle.characterCount()).toBe(13);
  });

  it('speaks only when the text crosses a threshold, not on every character', async () => {
    await mount({ profile: 'comment', characterLimit: 10, defaultValue: '<p>abcdef</p>' });
    await until(() => element.querySelector('.zre-counts') !== null);
    // There from the start, so that what it says is heard; silent for what the text held then.
    expect(spoken()).toBe('');

    type('gh');
    await until(() => spoken() === '8 of 10 characters');
    type('i');
    await until(() => shown() === '9/10');
    await pause(50);
    expect(spoken()).toBe('8 of 10 characters');

    type('jk');
    await until(() => spoken() === '1 character over the limit');
    type('l');
    await until(() => shown() === '−2');
    await pause(50);
    expect(spoken()).toBe('1 character over the limit');

    // Back under the limit, then under 80% of it.
    tiptap().commands.deleteRange({ from: 10, to: 13 });
    await until(() => spoken() === '9 of 10 characters');
    tiptap().commands.deleteRange({ from: 3, to: 10 });
    await until(() => spoken() === '2 of 10 characters');
    expect(counter()).toBeNull();
  });

  it('says nothing for a draft that comes back as the editor opens, nor for a value the host loads', async () => {
    const items = new Map<string, string>();
    const storage: EditorStorage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, String(value));
      },
      removeItem: (key) => {
        items.delete(key);
      },
    };
    writeDraft(storage, 'reply', { type: 'doc', content: [p('abcdefghi')] }, { now: Date.now(), ttlDays: 7 });
    const handle = await mount({ profile: 'comment', characterLimit: 10, host: { storage }, draft: { key: 'reply' } });

    // Back near the limit as the editor opened: shown, and not said.
    await until(() => shown() === '9/10');
    await pause(COUNTS_DELAY_MS + 50);
    expect(spoken()).toBe('');

    type('jk');
    await until(() => spoken() === '1 character over the limit');

    // The host's value, under 80% of the limit: the counter goes, and what it said goes with it.
    handle.setContent({ type: 'doc', content: [p('ab')] });
    await until(() => counter() === null);
    await pause(50);
    expect(spoken()).toBe('');

    type('cdefgh');
    await until(() => spoken() === '8 of 10 characters');
  });

  it('says how far over in Vietnamese, the numbers written as Vietnamese writes them', async () => {
    await mount({ profile: 'description', characterLimit: 2000, host: VIETNAMESE });
    type('a'.repeat(2035));
    await until(() => spoken() === 'Vượt quá 35 ký tự');
    expect(shown()).toBe('−35');

    tiptap().commands.deleteRange({ from: 1, to: 86 });
    await until(() => shown() === '1.950/2.000');
    expect(read()).toBe('1.950 trên 2.000 ký tự');
  });

  it('ignores a limit that is not a positive number', async () => {
    for (const characterLimit of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await mount({ profile: 'comment', characterLimit, defaultValue: '<p>abc</p>' });
      await pause(20);
      expect(element.querySelector('.zre-counts')).toBeNull();
      mounted?.destroy();
    }
  });

  it('counts what a note holds, hidden or not, as docStats counts it, and media as nothing', async () => {
    const handle = await mount({
      defaultValue: {
        type: 'doc',
        content: [
          // "a", Enter, "b": a character for the break between them.
          p('a'),
          p('b'),
          // Trimmed, with a mention as its chip reads, and nothing for an empty block.
          p('  Hi ', { type: 'mention', attrs: { id: 'u1', label: 'Lan' } }, '  '),
          p(),
          p('x', { type: 'hardBreak' }, 'y'),
          { type: 'codeBlock', content: [text('if (a)\n  b')] },
          { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('c')] }] }] },
          {
            type: 'details',
            attrs: { open: false },
            content: [
              { type: 'detailsSummary', content: [text('S')] },
              { type: 'detailsContent', content: [p('h')] },
            ],
          },
          { type: 'tabs', content: [tab('T1', p('one')), tab('T2', p('two'))] },
          { type: 'carousel', content: [image, p('cap')] },
          image,
        ],
      },
    });
    await until(() => line() !== null);

    // 13 lines, 38 characters in them and 12 breaks between them.
    expect(handle.characterCount()).toBe(50);
    expect(line()).toBe('17 words · 50 characters · 1 min read');
    expect(docStats(handle.getJSON(), 'en')).toEqual({ words: 17, characters: 50, readingMinutes: 1 });
  });

  it('tells a host that follows the count as the editor opens, and once a pause comes after a change', async () => {
    const told = vi.fn();
    await mount({ profile: 'description', defaultValue: '<p>Một hai</p>', onCharacterCountChange: told });
    await until(() => told.mock.calls.length === 1);
    expect(told).toHaveBeenLastCalledWith(7);
    // Nothing shows the counts on a description: the host follows them all the same.
    expect(element.querySelector('.zre-counts')).toBeNull();

    // Two changes, one pause: told once.
    type(' ba');
    type(' bốn');
    expect(told).toHaveBeenCalledTimes(1);
    await until(() => told.mock.calls.length === 2);
    expect(told).toHaveBeenLastCalledWith(14);

    // "hai" for "bay" leaves the number, and a selection that moves changes nothing: not told.
    tiptap().commands.insertContentAt({ from: 5, to: 8 }, 'bay');
    tiptap().commands.selectAll();
    await pause(COUNTS_DELAY_MS * 2);
    expect(told).toHaveBeenCalledTimes(2);
    // "ba bốn" as "baxbốn": a word less, as many characters, and nothing to tell.
    tiptap().commands.insertContentAt({ from: 11, to: 12 }, 'x');
    expect(tiptap().getText()).toBe('Một bay baxbốn');
    await pause(COUNTS_DELAY_MS * 2);
    expect(told).toHaveBeenCalledTimes(2);

    tiptap().commands.clearContent();
    await until(() => told.mock.calls.length === 3);
    expect(told).toHaveBeenLastCalledWith(0);
  });

  it('gives the host the count as it is now, before the counts shown catch up', async () => {
    const handle = await mount({ defaultValue: '<p>Một <strong>hai</strong></p>' });
    await until(() => line() !== null);
    expect(handle.characterCount()).toBe(7);

    type(' 👍🏽');
    // Asked at once: no wait, and an emoji with its modifier is one character.
    expect(handle.characterCount()).toBe(9);
    expect(line()).toBe('2 words · 7 characters · 1 min read');
    await until(() => line() === '2 words · 9 characters · 1 min read');
  });

  it("keeps the text's focus on a press on the foot: the status line, or a limit's counter", async () => {
    // Pressed as a finger or the mouse presses, the default being to move focus to what is pressed, or the page.
    const pressed = (target: Element) =>
      ['pointerdown', 'mousedown'].map((type) => {
        const press = new Event(type, { bubbles: true, cancelable: true });
        target.dispatchEvent(press);

        return press.defaultPrevented;
      });
    await mount({ defaultValue: '<p>Một hai ba</p>' });
    await until(() => line() !== null);
    // Right under the last line, where the caret goes to the end: the text keeps focus, and its keyboard.
    expect(pressed(element.querySelector('.zre-counts__line')!)).toEqual([true, true]);
    expect(pressed(element.querySelector('.zre-counts')!)).toEqual([true, true]);
    mounted?.destroy();

    await mount({ profile: 'comment', characterLimit: 10, defaultValue: '<p>abcdefghi</p>' });
    await until(() => shown() === '9/10');
    expect(pressed(counter()!)).toEqual([true, true]);
  });
});

describe("a limit's live region, as time goes by", () => {
  let root: Root | null;
  let container: HTMLElement;

  // act() flushes React's renders and effects in place, here only.
  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  });

  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'));
    root = null;
  });

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
    }
    container.remove();
    vi.useRealTimers();
  });

  /** The counts as this person's typing takes them, at once: the store's own wait is the store's spec's. */
  const typed = (characters: number) => {
    let stats: TextStats = { words: 1, characters, readingMinutes: 1 };
    const listeners = new Set<() => void>();
    const counts: EditorCounts = {
      get: () => stats,
      subscribe: (listener) => {
        listeners.add(listener);

        return () => {
          listeners.delete(listener);
        };
      },
      byEdit: () => true,
    };
    const type = (next: number) =>
      act(() => {
        stats = { ...stats, characters: next };
        listeners.forEach((listener) => listener());
      });

    return { counts, type };
  };
  const spoken = () => container.querySelector('[aria-live="polite"]')?.textContent ?? null;
  const shown = () => container.querySelector('.zre-counts__limit [aria-hidden="true"]')?.textContent ?? null;
  const elapse = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it('forgets what it said of a crossing a few seconds later, and waits again from a new one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { counts, type } = typed(8);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(CountsFooter, {
          counts,
          line: false,
          limit: 10,
          translate: (_key, english, params) => (params ? interpolate(english, params) : english),
        }),
      ),
    );
    // The counter's code in, if no spec before this one brought it: nothing said of where the text started.
    await vi.waitFor(() => expect(shown()).toBe('8/10'));
    expect(spoken()).toBe('');

    // Over the limit: said, and kept long enough to be read after a polite region's pause.
    type(11);
    expect(spoken()).toBe('1 character over the limit');
    elapse(SAID_FOR_MS - 1);
    expect(spoken()).toBe('1 character over the limit');
    // Then gone, while the counter goes on showing where the text is.
    elapse(1);
    expect(spoken()).toBe('');
    expect(shown()).toBe('−1');
    type(15);
    expect(spoken()).toBe('');

    // A crossing before the wait is over says its words in place of the last, and waits again.
    type(9);
    expect(spoken()).toBe('9 of 10 characters');
    elapse(SAID_FOR_MS - 1000);
    type(12);
    expect(spoken()).toBe('2 characters over the limit');
    elapse(SAID_FOR_MS - 1000);
    expect(spoken()).toBe('2 characters over the limit');
    elapse(1000);
    expect(spoken()).toBe('');

    // Gone from the page while it waits: the wait goes with it.
    type(9);
    expect(spoken()).toBe('9 of 10 characters');
    expect(vi.getTimerCount()).toBe(1);
    act(() => root?.unmount());
    root = null;
    expect(vi.getTimerCount()).toBe(0);
  });
});
