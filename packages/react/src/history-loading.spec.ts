// Version history's sheet loads the first time it opens (use-version-history.ts).
// Here its chunk fails to load once, as it would offline: the editor says so
// in its notice and gives focus back, and the next press loads it, the dock
// out of the way while it comes.
import type { JSONContent } from '@tiptap/core';

import type { HistoryProvider } from './models/history-provider.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** How the sheet's chunk loads: the loads that fail next, one held until the spec lets it go, and how many were asked for. */
const chunk = vi.hoisted(() => ({ failures: 0, held: null as Promise<void> | null, asked: 0 }));

vi.mock('./mobile/history-sheet.js', async (importOriginal) => {
  chunk.asked += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('offline');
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

  it('says so when it cannot load, and loads it on the next press, the dock out of the way meanwhile', async () => {
    chunk.failures = 1;
    mounted = mountEditor(element, { defaultValue: doc('Current words'), host: { history } });

    await chooseHistory();
    await until(() => notice() === UNAVAILABLE);
    expect(sheet('.zre-history__body')).toBeNull();
    expect(button('More options')).not.toBeNull();
    await until(() => document.activeElement === element.querySelector('.ProseMirror'));

    let letGo: () => void = () => undefined;
    chunk.held = new Promise((resolve) => (letGo = resolve));
    await chooseHistory();
    await until(() => button('More options') === null);
    expect(sheet('.zre-history__body')).toBeNull();

    letGo();
    await until(() => sheet('.zre-history__body') !== null);
    expect(chunk.asked).toBe(2);
  });
});
