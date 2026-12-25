// Version history's sheet loads the first time it opens (use-version-history.ts).
// Here its chunk fails to load, as it would offline: the editor says so in its
// notice and gives focus back, unless something else took it meanwhile, and the
// next press loads it, the dock out of reach while it comes.
import type { JSONContent } from '@tiptap/core';

import type { HistoryProvider } from './models/history-provider.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** How the sheet's chunk loads: the loads that fail next, one held until the spec lets it go, and how many were asked for. */
const chunk = vi.hoisted(() => ({ failures: 0, held: null as Promise<void> | null, asked: 0 }));

vi.mock('./mobile/history-sheet.js', async (importOriginal) => {
  chunk.asked += 1;
  await chunk.held;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('offline');
  }

  return importOriginal();
});

/** Holds the next load back until the spec lets it go. */
function hold(): () => void {
  let letGo: () => void = () => undefined;
  chunk.held = new Promise((resolve) => (letGo = resolve));

  return () => {
    chunk.held = null;
    letGo();
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

const doc = (text: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const UNAVAILABLE = "Couldn't load version history. Check your connection and try again.";

describe("version history's sheet, loaded the first time it opens", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  const history: HistoryProvider = {
    list: () => Promise.resolve([]),
    load: () => Promise.resolve(doc('Kept words')),
  };

  const button = (label: string) => element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const sheet = (selector: string) => document.body.querySelector<HTMLElement>(selector);
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  const chooseHistory = async () => {
    await until(() => button('More options') !== null);
    button('More options')?.click();
    await until(() => sheet('[data-item="history"]') !== null);
    sheet('[data-item="history"]')?.click();
  };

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
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    document.body.querySelectorAll('.zre-sheet').forEach((left) => left.remove());
  });

  // These two first: the last one loads the sheet's code for the rest of the file.
  it('leaves focus in a field someone went on to while the code failed to load', async () => {
    mounted = mountEditor(element, { defaultValue: doc('Current words'), host: { history } });
    const title = document.body.appendChild(document.createElement('input'));
    try {
      const letGo = hold();
      chunk.failures = 1;
      await chooseHistory();
      await until(() => element.querySelector<HTMLElement>('.zre-dock')?.inert === true);
      // The page's title, say, while the code is on its way: what is typed there stays there.
      title.focus();
      letGo();
      await until(() => notice() === UNAVAILABLE);
      await pause(50);
      expect(document.activeElement).toBe(title);
    } finally {
      title.remove();
    }
  });

  it('leaves focus in the text if someone went into it, though the More button opened the sheet', async () => {
    mounted = mountEditor(element, { defaultValue: doc('Current words'), host: { history } });
    await until(() => button('More options') !== null);
    // Reached with the keyboard: focus would go back to it.
    button('More options')!.focus();
    const letGo = hold();
    chunk.failures = 1;
    await chooseHistory();
    await until(() => element.querySelector<HTMLElement>('.zre-dock')?.inert === true);
    const text = element.querySelector<HTMLElement>('.ProseMirror')!;
    text.focus();
    letGo();
    await until(() => notice() === UNAVAILABLE);
    await until(() => element.querySelector<HTMLElement>('.zre-dock')?.inert === false);
    await pause(50);
    // Not pulled out of the text to the More button, where a space typed would open it.
    expect(document.activeElement).toBe(text);
  });

  it('says so when it cannot load, and loads it on the next press, the dock out of reach meanwhile', async () => {
    // As the page opens: the specs before this one asked twice.
    chunk.asked = 0;
    chunk.failures = 1;
    mounted = mountEditor(element, { defaultValue: doc('Current words'), host: { history } });

    await chooseHistory();
    await until(() => notice() === UNAVAILABLE);
    expect(sheet('.zre-history__body')).toBeNull();
    expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(false);
    await until(() => document.activeElement === element.querySelector('.ProseMirror'));

    const letGo = hold();
    await chooseHistory();
    await until(() => element.querySelector<HTMLElement>('.zre-dock')?.inert === true);
    expect(sheet('.zre-history__body')).toBeNull();

    letGo();
    await until(() => sheet('.zre-history__body') !== null);
    expect(chunk.asked).toBe(2);
  });
});
