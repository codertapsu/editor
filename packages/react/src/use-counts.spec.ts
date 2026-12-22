import { textStats } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/core';

import { COUNTS_DELAY_MS } from './editor/counts.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

// The counts are editor-core's, a text block at a time: this spy only tells when one is counted.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, textStats: vi.fn(core.textStats) };
});

/**
 * The counts' chunks as a browser fetches them: how often each was asked
 * for, held back while a test wants it on its way, and failing as often as
 * a test says, as offline. A chunk that loaded stays loaded (a module), so
 * the tests run in order, each with what the ones before it loaded.
 */
const chunks = vi.hoisted(() => {
  const chunk = () => ({ asked: 0, failures: 0, held: null as Promise<void> | null, release: () => undefined });

  return { line: chunk(), limit: chunk(), info: chunk() };
});

type Chunk = (typeof chunks)['line'];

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

vi.mock('./counts-line.js', async (importOriginal) => {
  await fetched(chunks.line);

  return importOriginal();
});

vi.mock('./counts-limit.js', async (importOriginal) => {
  await fetched(chunks.limit);

  return importOriginal();
});

vi.mock('./mobile/counts-sheet.js', async (importOriginal) => {
  await fetched(chunks.info);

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
    vi.mocked(textStats).mockClear();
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
  // At the end of the last paragraph, as typing there would.
  const type = (text: string) => tiptap().commands.insertContentAt(tiptap().state.doc.content.size - 1, text);
  const line = () => element.querySelector('.zre-counts__line')?.textContent ?? null;
  const row = () => element.querySelector('.zre-counts--shown');
  const counter = () => element.querySelector('.zre-counts__limit');
  const shown = () => counter()?.querySelector('[aria-hidden="true"]')?.textContent ?? null;
  const spoken = () => element.querySelector('.zre-counts [aria-live="polite"]')?.textContent ?? null;
  const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Info"]');
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  // The page's height changed (jsdom's is 768): the editor reads its pointer again.
  const resized = (height: number) => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
    window.dispatchEvent(new Event('resize'));
  };
  const openInfo = async () => {
    tiptap().commands.focus();
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="info"]') !== null);
    document.querySelector<HTMLElement>('[data-item="info"]')!.click();
  };

  it('loads no status line on touch, nor where the foot shows only a limit', async () => {
    touchScreen();
    await mount({ defaultValue: '<p>Một hai ba</p>' });
    await pause(50);
    mounted?.destroy();
    vi.restoreAllMocks();
    await mount({ profile: 'comment', characterLimit: 280, defaultValue: '<p>Một hai ba</p>' });
    await pause(50);

    expect(chunks.line.asked).toBe(0);
    expect(element.querySelector('.zre-counts')).not.toBeNull();
    expect(row()).toBeNull();
  });

  it("takes the status line's row as a note opens with a mouse, then draws the line as its code comes", async () => {
    // Offline as the first note opens: asked for at once, and the row it took goes again.
    chunks.line.failures = 2;
    await mount({ characterLimit: 1000, defaultValue: '<p>Một hai ba</p>' });
    await until(() => chunks.line.asked === 1);
    await until(() => row() === null);
    expect(line()).toBeNull();

    // On touch for a while, then back to a mouse: the same foot (its limit
    // keeps it) asks again, its row taken again while the code is on its way.
    touchScreen();
    resized(767);
    await pause(300);
    vi.restoreAllMocks();
    hold(chunks.line);
    resized(768);
    await until(() => chunks.line.asked === 2);
    await until(() => row() !== null);
    chunks.line.release();
    await until(() => row() === null);
    mounted?.destroy();
    vi.mocked(textStats).mockClear();

    // The next note asks for it again. Its row is there with the text, from
    // the first commit, so that the frame keeps its size as the line comes;
    // and nothing is counted until the line can show it.
    hold(chunks.line);
    const reserved: boolean[] = [];
    await mount({
      defaultValue: '<p>Một hai ba</p>',
      onReady: (handle) => {
        if (handle) {
          reserved.push(row() !== null);
        }
      },
    });
    expect(reserved[0]).toBe(true);
    expect(chunks.line.asked).toBe(3);
    await pause(COUNTS_DELAY_MS + 50);
    expect(line()).toBeNull();
    expect(textStats).not.toHaveBeenCalled();

    chunks.line.release();
    await until(() => line() === '3 words · 10 characters · 1 min read');
    expect(row()).not.toBeNull();
  });

  it("loads a limit's counter once the text reaches 60% of the limit, and says a crossing made before it came", async () => {
    await mount({ profile: 'comment', characterLimit: 10 });
    type('abcde');
    await pause(COUNTS_DELAY_MS * 2);
    // Under 60% of the limit: nothing asked for.
    expect(chunks.limit.asked).toBe(0);

    // Offline as the text reaches 60%: asked for, and nothing shows.
    chunks.limit.failures = 1;
    type('f');
    await until(() => chunks.limit.asked === 1);
    await pause(50);
    expect(counter()).toBeNull();

    // Past 80%, still offline: asked for again, its row taken while it is
    // on its way, and gone again when it fails.
    chunks.limit.failures = 1;
    hold(chunks.limit);
    type('gh');
    await until(() => chunks.limit.asked === 2);
    await until(() => row() !== null);
    chunks.limit.release();
    await until(() => row() === null);
    expect(counter()).toBeNull();

    // Over the limit before the code is in: asked for again, the counter
    // drawn as it comes, and the crossing said then.
    hold(chunks.limit);
    type('ijk');
    await until(() => chunks.limit.asked === 3);
    await pause(50);
    expect(row()).not.toBeNull();
    expect(counter()).toBeNull();
    expect(spoken()).toBe('');
    chunks.limit.release();
    await until(() => shown() === '−1');
    expect(spoken()).toBe('1 character over the limit');

    // In from then on: the counter follows at once.
    type('l');
    await until(() => shown() === '−2');
    expect(chunks.limit.asked).toBe(3);
  });

  it('loads no Info sheet until Info opens, and the host still has its count', async () => {
    const handle = await mount({ profile: 'comment', defaultValue: '<p>Một hai</p>' });
    tiptap().commands.insertContentAt(tiptap().state.doc.content.size - 1, ' ba');
    await pause(50);

    expect(handle.characterCount()).toBe(10);
    expect(chunks.info.asked).toBe(0);
    expect(element.querySelector('.zre-counts')).toBeNull();
  });

  // Before the next one, which loads the sheet's code for the rest of the file.
  it("leaves focus where someone took it while the Info sheet's code failed to load", async () => {
    touchScreen();
    await mount({ defaultValue: '<p>Một hai ba</p>' });
    const title = document.body.appendChild(document.createElement('input'));
    try {
      hold(chunks.info);
      chunks.info.failures = 1;
      await openInfo();
      await until(() => chunks.info.asked === 1);
      // The page's title, say, while the code is on its way: what is typed there stays there.
      title.focus();
      chunks.info.release();
      await until(() => notice() === "Couldn't load Info. Check your connection and try again.");
      await pause(50);
      expect(document.activeElement).toBe(title);
      expect(tiptap().view.hasFocus()).toBe(false);
    } finally {
      title.remove();
    }
  });

  it('loads the Info sheet as it first opens, says so when it cannot, and asks again after a failure', async () => {
    touchScreen();
    await mount({ defaultValue: '<p>Một hai ba</p>' });
    await pause(50);
    // As the page opens: the spec before this one asked once.
    chunks.info.asked = 0;

    // Offline: the sheet never shows, the notice says why, and with nothing
    // else focused the editor has focus back, and its dock.
    hold(chunks.info);
    chunks.info.failures = 1;
    await openInfo();
    await until(() => chunks.info.asked === 1);
    expect(sheet()).toBeNull();
    expect(button('More options')).toBeNull();
    expect(notice()).toBe('');
    chunks.info.release();
    await until(() => button('More options') !== null);
    expect(sheet()).toBeNull();
    expect(tiptap().view.hasFocus()).toBe(true);
    await until(() => notice() === "Couldn't load Info. Check your connection and try again.");

    // Online again: the next Info asks for it again, and it opens.
    await openInfo();
    await until(() => sheet() !== null);
    expect(chunks.info.asked).toBe(2);
    expect(sheet()!.querySelector('.zre-counts-sheet__row dd')?.textContent).toBe('3');
  });
});
