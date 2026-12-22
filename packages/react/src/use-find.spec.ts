import type { Editor, JSONContent } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/**
 * The find bar's chunks as a browser fetches them: how often each was asked
 * for, held back while a test wants it on its way, and failing as often as a
 * test says, as offline. A chunk that loaded stays loaded (a module), so the
 * tests run in order, each with what the ones before it loaded.
 */
const chunks = vi.hoisted(() => {
  const chunk = () => ({ asked: 0, failures: 0, held: null as Promise<void> | null, release: () => undefined });

  return { bar: chunk(), replace: chunk() };
});

type Chunk = (typeof chunks)['bar'];

function hold(chunk: Chunk): void {
  chunk.held = new Promise<void>((resolve) => {
    chunk.release = () => {
      chunk.held = null;
      resolve();
    };
  });
}

async function fetched(chunk: Chunk): Promise<void> {
  chunk.asked += 1;
  await chunk.held;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new TypeError('Failed to fetch dynamically imported module');
  }
}

vi.mock('./find-bar.js', async (importOriginal) => {
  await fetched(chunks.bar);

  return importOriginal();
});

vi.mock('./find-replace-row.js', async (importOriginal) => {
  await fetched(chunks.replace);

  return importOriginal();
});

/** Waits on real timers: React schedules its commits, and the chunks come when they come. */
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

/** A phone's pointer: the dock rides the keyboard, and Find is in More options. */
function touchScreen() {
  return vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(pointer: coarse)',
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );
}

const doc = (line: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: line }] }],
});

describe('the find bar loads when it is first needed', () => {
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
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    vi.restoreAllMocks();
  });

  const mount = async (props: RichEditorProps) => {
    mounted = mountEditor(element, props);
    await until(() => mounted?.handle != null);

    return mounted.handle!;
  };
  const tiptap = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const bar = () => document.querySelector<HTMLElement>('[role="search"]');
  const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? null;
  const modF = () =>
    tiptap().view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }),
    );
  const openMore = async () => {
    tiptap().commands.focus();
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="find"]') !== null);
  };

  it('loads nothing until Find is near or asked for, and nothing where there is no find', async () => {
    await mount({ defaultValue: doc('Một hai') });
    tiptap().commands.insertContentAt(1, 'Ba ');
    await pause(50);
    expect(chunks.bar.asked).toBe(0);
    mounted?.destroy();

    // A comment, with a mouse: neither the text's focus nor Mod-F asks for it.
    await mount({ profile: 'comment', defaultValue: doc('Một hai') });
    tiptap().commands.focus();
    await until(() => tiptap().view.hasFocus());
    modF();
    await pause(50);
    expect(chunks.bar.asked).toBe(0);
  });

  it('loads it as More options opens on touch, says when it cannot, and asks again on the next press', async () => {
    touchScreen();
    await mount({ defaultValue: doc('Một hai') });

    // Offline as More options opens: nothing asked for yet, so nothing said.
    hold(chunks.bar);
    chunks.bar.failures = 2;
    await openMore();
    expect(chunks.bar.asked).toBe(1);
    chunks.bar.release();
    await pause(20);
    expect(notice()).toBe('');

    // Still offline as Find is pressed: the bar stays closed, and the notice says why.
    document.querySelector<HTMLElement>('[data-item="find"]')!.click();
    await until(() => chunks.bar.asked === 2);
    await until(() => notice() === "Couldn't load Find. Check your connection and try again.");
    expect(bar()).toBeNull();

    // Online again: the next press asks for it again (Mod-F, a tablet's keyboard), and the bar opens.
    modF();
    await until(() => bar() !== null);
    expect(chunks.bar.asked).toBe(3);
    expect(chunks.replace.asked).toBe(0);
  });

  it('loads the replace row the first time Replace is pressed, says when it cannot, and asks again', async () => {
    await mount({ defaultValue: doc('Một hai') });
    modF();
    await until(() => bar() !== null);
    const toggle = () => bar()!.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    const row = () => bar()!.querySelector('input[aria-label="Replace with"]');
    expect(chunks.replace.asked).toBe(0);

    hold(chunks.replace);
    chunks.replace.failures = 1;
    toggle().click();
    await until(() => chunks.replace.asked === 1);
    expect(row()).toBeNull();
    chunks.replace.release();
    await until(() => toggle().getAttribute('aria-expanded') === 'false');
    expect(row()).toBeNull();
    await until(() => notice() === "Couldn't load Replace. Check your connection and try again.");

    toggle().click();
    await until(() => row() !== null);
    expect(chunks.replace.asked).toBe(2);
  });
});
