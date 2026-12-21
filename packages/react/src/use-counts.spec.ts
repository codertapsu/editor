import type { Editor } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/**
 * The Info sheet's chunk as a browser fetches it: how often it was asked
 * for, held back while a test wants it on its way, and failing as often as
 * a test says, as offline. Once loaded it stays loaded (a module), so the
 * tests run in order, each with what the ones before it loaded.
 */
const info = vi.hoisted(() => ({
  asked: 0,
  failures: 0,
  held: null as Promise<void> | null,
  release: () => undefined,
}));

function hold(): void {
  info.held = new Promise<void>((resolve) => {
    info.release = () => {
      info.held = null;
      resolve();
    };
  });
}

vi.mock('./mobile/counts-sheet.js', async (importOriginal) => {
  info.asked += 1;
  await info.held;
  if (info.failures > 0) {
    info.failures -= 1;
    throw new TypeError('Failed to fetch dynamically imported module');
  }

  return importOriginal();
});

/** Waits on real timers: React schedules its commits, and the chunk comes when it comes. */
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

/** A phone's pointer: the dock rides the keyboard, and the counts are in More options. */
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

describe('the counts as the editor opens, and the Info sheet when it first opens', () => {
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
  const line = () => element.querySelector('.zre-counts__line')?.textContent ?? null;
  const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Info"]');
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const openInfo = async () => {
    tiptap().commands.focus();
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="info"]') !== null);
    document.querySelector<HTMLElement>('[data-item="info"]')!.click();
  };

  it('draws the status line with the note, as it opens, with nothing to load first', async () => {
    // What the page shows as the handle first comes, in the same commit as
    // the text: no code fetched after it could be in by then.
    const drawn: (string | null)[] = [];
    await mount({
      defaultValue: '<p>Một hai ba</p>',
      onReady: (handle) => {
        if (handle) {
          drawn.push(line());
        }
      },
    });

    expect(drawn[0]).toBe('3 words · 10 characters · 1 min read');
    expect(info.asked).toBe(0);
  });

  it('loads no Info sheet until Info opens, and the host still has its count', async () => {
    const handle = await mount({ profile: 'comment', defaultValue: '<p>Một hai</p>' });
    tiptap().commands.insertContentAt(tiptap().state.doc.content.size - 1, ' ba');
    await pause(50);

    expect(handle.characterCount()).toBe(10);
    expect(info.asked).toBe(0);
    expect(element.querySelector('.zre-counts')).toBeNull();
  });

  it('loads the Info sheet as it first opens, says so when it cannot, and asks again after a failure', async () => {
    touchScreen();
    await mount({ defaultValue: '<p>Một hai ba</p>' });
    await pause(50);
    expect(info.asked).toBe(0);

    // Offline: the sheet never shows, the notice says why, and the editor has its dock back.
    hold();
    info.failures = 1;
    await openInfo();
    await until(() => info.asked === 1);
    expect(sheet()).toBeNull();
    expect(button('More options')).toBeNull();
    expect(notice()).toBe('');
    info.release();
    await until(() => button('More options') !== null);
    expect(sheet()).toBeNull();
    await until(() => notice() === "Couldn't load Info. Check your connection and try again.");

    // Online again: the next Info asks for it again, and it opens.
    await openInfo();
    await until(() => sheet() !== null);
    expect(info.asked).toBe(2);
    expect(sheet()!.querySelector('.zre-counts-sheet__row dd')?.textContent).toBe('3');
  });
});
