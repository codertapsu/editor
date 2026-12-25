// AI help's sheet loads, with the host's Markdown, the first time AI help
// opens (use-ai.tsx), through one promise per Markdown loader, forgotten
// when it fails. Here its chunk fails to load once, as it would offline, and
// then the host's Markdown does: each time the editor says so in its notice,
// gives focus back and leaves nothing open or waiting, and the next press
// asks again, the dock out of reach while it comes, and the sheet's frame
// in its place, with Close. The first spec must run first: once the chunk is
// in, it stays in.
import * as markdown from '@codertapsu/editor-core/markdown';
import type { JSONContent } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** How the sheet's chunk loads: the loads that fail next, one held until the spec lets it go, and how many were asked for. */
const chunk = vi.hoisted(() => ({ failures: 0, held: null as Promise<void> | null, asked: 0 }));

vi.mock('./mobile/ai-sheet.js', async (importOriginal) => {
  chunk.asked += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('Failed to fetch dynamically imported module');
  }
  await chunk.held;

  return importOriginal();
});

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const NOTE: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'We chose the hall.' }] }],
};
const UNAVAILABLE = "Couldn't open Write with AI. Check your connection and try again.";
const LOADING = 'Opening Write with AI…';

describe("AI help's sheet, loaded the first time it opens", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const ai = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
  const sheet = () => document.body.querySelector<HTMLElement>('[role="dialog"][aria-label="Write with AI"]');
  /** The sheet itself, its code in: its actions show, past its frame. */
  const actions = () => sheet()?.querySelector('.zre-sheet__item') != null;
  const notice = () => element.querySelector('.zre__notice')?.textContent;

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    chunk.failures = 0;
    chunk.held = null;
    chunk.asked = 0;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  it('says so when its chunk cannot load, leaves nothing stuck, and loads it on the next press', async () => {
    const loader = vi.fn(() => Promise.resolve(markdown));
    mounted = mountEditor(element, { defaultValue: NOTE, host: { ai: { run: vi.fn() }, markdown: loader } });
    await until(() => ai() !== null);
    chunk.failures = 1;

    ai()?.click();
    await until(() => notice() === UNAVAILABLE);
    expect(sheet()).toBeNull();
    // The dock takes presses again: nothing is left open, nor waiting.
    expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(false);
    await until(() => document.activeElement === element.querySelector('.ProseMirror'));
    expect(chunk.asked).toBe(1);

    let release: () => void = () => undefined;
    chunk.held = new Promise((resolve) => {
      release = resolve;
    });
    ai()?.click();
    // While it comes, the dock waits, as for every sheet, and the sheet's frame shows at once,
    // with focus in it: a line that says it is loading, and Close.
    await until(() => element.querySelector<HTMLElement>('.zre-dock')?.inert === true);
    expect(sheet()?.textContent).toContain(LOADING);
    expect(sheet()?.contains(document.activeElement)).toBe(true);
    expect(sheet()?.querySelector('.zre-sheet__close')).not.toBeNull();
    expect(sheet()?.querySelector('.zre-sheet__item')).toBeNull();

    release();
    await until(actions);
    expect(sheet()?.textContent).not.toContain(LOADING);
    expect(sheet()?.contains(document.activeElement)).toBe(true);
    expect(chunk.asked).toBe(2);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it.each<[string, string, () => void, (loaded: { resolve: () => void; reject: () => void }) => void]>([
    [
      'Close',
      'comes',
      () => sheet()?.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click(),
      (l) => l.resolve(),
    ],
    [
      'Escape',
      'fails',
      () => sheet()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      (l) => l.reject(),
    ],
  ])(
    'lets the person out while it loads (%s): focus goes back to the text, and nothing opens, nor says anything, when the load then %s',
    async (_, __, leave, settle) => {
      const loaded = { resolve: () => undefined, reject: () => undefined } as {
        resolve: () => void;
        reject: () => void;
      };
      const loader = vi.fn(
        () =>
          new Promise<typeof markdown>((resolve, reject) => {
            loaded.resolve = () => resolve(markdown);
            loaded.reject = () => reject(new Error('offline'));
          }),
      );
      mounted = mountEditor(element, { defaultValue: NOTE, host: { ai: { run: vi.fn() }, markdown: loader } });
      await until(() => ai() !== null);

      ai()?.click();
      await until(() => sheet()?.textContent?.includes(LOADING) === true);
      leave();
      await until(() => sheet() === null);
      expect(ai()).not.toBeNull();
      await until(() => document.activeElement === element.querySelector('.ProseMirror'));

      settle(loaded);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sheet()).toBeNull();
      expect(notice()).toBeFalsy();
      expect(ai()).not.toBeNull();
    },
  );

  it("asks for the host's Markdown once, for every opening and every editor it is lent to", async () => {
    const loader = vi.fn(() => Promise.resolve(markdown));
    const host = { ai: { run: vi.fn() }, markdown: loader };
    const other = document.body.appendChild(document.createElement('div'));
    mounted = mountEditor(element, { defaultValue: NOTE, host });
    const second = mountEditor(other, { defaultValue: NOTE, host });
    const secondAi = () => other.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
    try {
      await until(() => ai() !== null && secondAi() !== null);

      ai()?.click();
      await until(actions);
      sheet()?.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click();
      await until(() => sheet() === null);
      secondAi()?.click();
      await until(actions);
      expect(loader).toHaveBeenCalledOnce();
    } finally {
      second.destroy();
    }
  });

  it("says so when the host's Markdown cannot load, and asks the host again on the next press", async () => {
    const loader = vi
      .fn<() => Promise<typeof markdown>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(markdown);
    mounted = mountEditor(element, { defaultValue: NOTE, host: { ai: { run: vi.fn() }, markdown: loader } });
    await until(() => ai() !== null);

    ai()?.click();
    await until(() => notice() === UNAVAILABLE);
    expect(sheet()).toBeNull();
    expect(loader).toHaveBeenCalledOnce();

    ai()?.click();
    await until(actions);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
