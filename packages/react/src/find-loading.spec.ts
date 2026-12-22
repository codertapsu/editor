// The find bar's code, on its way as Mod-F is pressed with a mouse
// (use-find.tsx). It is asked for as soon as the text has focus, so that it is
// usually in by the chord; when it is not, the text lets go of focus until it
// comes, so that what is typed for the bar never goes into the note. Its own
// file: the code, once it has loaded, stays loaded for the file, and these
// tests want it on its way.
import type { Editor, JSONContent } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** How the bar's chunk loads: the loads that fail next, one held until the spec lets it go, and how many were asked for. */
const chunk = vi.hoisted(() => ({ failures: 0, held: null as Promise<void> | null, asked: 0 }));

vi.mock('./find-bar.js', async (importOriginal) => {
  chunk.asked += 1;
  await chunk.held;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new TypeError('Failed to fetch dynamically imported module');
  }

  return importOriginal();
});

/** Holds the next loads back until the spec lets them go. */
function hold(): () => void {
  let letGo: () => void = () => undefined;
  chunk.held = new Promise((resolve) => (letGo = resolve));

  return () => {
    chunk.held = null;
    letGo();
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits on real timers: React schedules its commits, and the chunk comes when it comes. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const LINE = 'Họp với khách hàng';
const doc = (text: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const UNAVAILABLE = "Couldn't load Find. Check your connection and try again.";

describe("the find bar's code, on its way as Mod-F is pressed", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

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
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    document.querySelectorAll('body > input').forEach((input) => input.remove());
  });

  const mount = async () => {
    mounted = mountEditor(element, { defaultValue: doc(LINE) });
    await until(() => mounted?.handle != null);
  };
  const tiptap = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const bar = () => document.querySelector<HTMLElement>('[role="search"]');
  const field = () => bar()?.querySelector<HTMLInputElement>('input[aria-label="Find in note"]') ?? null;
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? null;
  const modF = () =>
    tiptap().view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }),
    );
  /** "khách" selected in the text, which has focus. */
  const selectWord = async () => {
    const from = LINE.indexOf('khách') + 1;
    tiptap().commands.setTextSelection({ from, to: from + 'khách'.length });
    tiptap().commands.focus();
    await until(() => tiptap().view.hasFocus());
  };

  it('asks for the code as the text takes focus with a mouse, and says nothing if it cannot come', async () => {
    await mount();
    const before = chunk.asked;
    const letGo = hold();
    chunk.failures = 1;
    await pause(50);
    expect(chunk.asked).toBe(before);

    await selectWord();
    await until(() => chunk.asked === before + 1);
    letGo();
    await pause(50);
    expect(notice()).toBe('');
    expect(bar()).toBeNull();
    expect(tiptap().view.hasFocus()).toBe(true);
  });

  it('lets go of the text on Mod-F while the code is on its way, and has it back if the code cannot come', async () => {
    await mount();
    const letGo = hold();
    // The load as the text took focus, and the one as focus came back.
    chunk.failures = 2;
    const before = chunk.asked;
    await selectWord();
    await until(() => chunk.asked > before);

    // Inside the chord: nothing has focus, so what is typed goes nowhere.
    modF();
    expect(tiptap().view.hasFocus()).toBe(false);
    expect(document.activeElement).toBe(document.body);
    expect(bar()).toBeNull();

    letGo();
    await until(() => notice() === UNAVAILABLE);
    expect(bar()).toBeNull();
    await until(() => tiptap().view.hasFocus());
    expect(tiptap().state.doc.textContent).toBe(LINE);
    await until(() => chunk.failures === 0);
  });

  it('leaves focus where someone took it while the code failed to load', async () => {
    await mount();
    const letGo = hold();
    chunk.failures = 1;
    const before = chunk.asked;
    await selectWord();
    await until(() => chunk.asked > before);

    modF();
    // Someone goes on to a field outside the editor while the code is on its way.
    const outside = document.body.appendChild(document.createElement('input'));
    outside.focus();

    letGo();
    await until(() => notice() === UNAVAILABLE);
    await pause(50);
    expect(document.activeElement).toBe(outside);
    expect(tiptap().view.hasFocus()).toBe(false);
  });

  it('opens the bar with what was selected once the code comes, the note as it was', async () => {
    await mount();
    const letGo = hold();
    const before = chunk.asked;
    await selectWord();
    await until(() => chunk.asked > before);
    const asked = chunk.asked;

    modF();
    expect(tiptap().view.hasFocus()).toBe(false);

    letGo();
    await until(() => bar() !== null);
    expect(field()!.value).toBe('khách');
    expect(document.activeElement).toBe(field());
    expect(tiptap().state.doc.textContent).toBe(LINE);
    // The chord asked for no second load: the one under way served it.
    expect(chunk.asked).toBe(asked);
  });
});
