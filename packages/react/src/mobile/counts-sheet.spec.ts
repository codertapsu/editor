import type { Editor } from '@tiptap/core';

import { COUNTS_DELAY_MS } from '../editor/counts.js';
import type { MountedEditor } from '../models/mounted-editor.model.js';
import type { RichEditorProps } from '../models/rich-editor-props.model.js';
import { mountEditor } from '../mount-editor.js';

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

describe('counts on touch', () => {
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
    touchScreen();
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
  const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Info"]');
  const rows = () =>
    [...(sheet()?.querySelectorAll('.zre-counts-sheet__row') ?? [])].map((row) => [
      row.querySelector('dt')?.textContent,
      row.querySelector('dd')?.textContent,
    ]);
  const openMore = async () => {
    tiptap().commands.focus();
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item]') !== null);
  };

  it('offers Info in More options instead of a line under the text', async () => {
    await mount({ defaultValue: '<p>Một hai ba</p>' });
    await openMore();

    expect(element.querySelector('.zre-counts')).toBeNull();
    const info = document.querySelector<HTMLElement>('[data-item="info"]');
    expect(info?.textContent).toBe('Info');
    expect(info?.querySelector('[data-icon="info"]')).not.toBeNull();
  });

  it('opens a sheet with each count beside its name, kept current while it is open', async () => {
    await mount({ defaultValue: '<p>Một hai ba</p>' });
    await openMore();
    document.querySelector<HTMLElement>('[data-item="info"]')!.click();
    await until(() => sheet() !== null);

    expect(rows()).toEqual([
      ['Words', '3'],
      ['Characters', '10'],
      ['Reading time', '1 min read'],
    ]);
    // Nothing to do in it but close it; the dock stays away meanwhile.
    await until(() => document.activeElement?.textContent === 'Close');
    expect(button('More options')).toBeNull();

    // A change while it is open, a collaborator's say.
    tiptap().commands.insertContentAt(tiptap().state.doc.content.size - 1, ' bốn');
    await until(() => rows()[0]?.[1] === '4');
    expect(rows()[1]?.[1]).toBe('14');

    sheet()!.querySelector<HTMLButtonElement>('.zre-sheet__close')!.click();
    await until(() => sheet() === null);
    // Closed, the editor has focus back, and with it the dock.
    await until(() => button('More options') !== null);
  });

  it('counts the note as it is when the sheet opens again', async () => {
    await mount({ defaultValue: '<p>Một</p>' });
    await openMore();
    document.querySelector<HTMLElement>('[data-item="info"]')!.click();
    await until(() => sheet() !== null);
    expect(rows()[0]?.[1]).toBe('1');
    sheet()!.querySelector<HTMLButtonElement>('.zre-sheet__close')!.click();
    await until(() => sheet() === null);

    tiptap().commands.setContent('<p>Một hai</p><p>Ba bốn năm</p>');
    await openMore();
    document.querySelector<HTMLElement>('[data-item="info"]')!.click();
    await until(() => sheet() !== null);
    // At once, not COUNTS_DELAY_MS later.
    expect(rows()[0]?.[1]).toBe('5');
    expect(rows()[2]?.[1]).toBe('1 min read');
  });

  it('says it in Vietnamese, "Under a minute" for an empty note', async () => {
    await mount({ host: { i18n: { locale: () => 'vi', subscribe: () => () => undefined } } });
    tiptap().commands.focus();
    await until(() => button('Tuỳ chọn khác') !== null);
    button('Tuỳ chọn khác')!.click();
    await until(() => document.querySelector('[data-item="info"]') !== null);
    expect(document.querySelector('[data-item="info"]')?.textContent).toBe('Thông tin');
    document.querySelector<HTMLElement>('[data-item="info"]')!.click();

    await until(() => document.querySelector('[role="dialog"][aria-label="Thông tin"]') !== null);
    const dialog = document.querySelector('[role="dialog"][aria-label="Thông tin"]')!;
    expect([...dialog.querySelectorAll('dt, dd')].map((each) => each.textContent)).toEqual([
      'Số từ',
      '0',
      'Số ký tự',
      '0',
      'Thời gian đọc',
      'Dưới 1 phút đọc',
    ]);
  });

  it('in a dialog, where the dock sits over the text, has the dock wait while it is open', async () => {
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.appendChild(element);
    try {
      await mount({ defaultValue: '<p>Một hai ba</p>' });
      // Inline in a dialog: the dock shows with focus or without.
      await until(() => element.querySelector('.zre-dock--inline button[aria-label="More options"]') !== null);
      element.querySelector<HTMLButtonElement>('button[aria-label="More options"]')!.click();
      await until(() => dialog.querySelector('[data-item="info"]') !== null);
      dialog.querySelector<HTMLElement>('[data-item="info"]')!.click();
      await until(() => sheet() !== null);

      // In the dialog, not out of a screen reader's reach; the dock waits meanwhile.
      expect(dialog.contains(sheet())).toBe(true);
      expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(true);
      sheet()!.querySelector<HTMLButtonElement>('.zre-sheet__close')!.click();
      await until(() => element.querySelector<HTMLElement>('.zre-dock')?.inert === false);
    } finally {
      mounted?.destroy();
      dialog.remove();
    }
  });

  it('offers no Info on a comment, which has no More options', async () => {
    await mount({ defaultValue: '<p>Một hai ba</p>', profile: 'comment' });
    tiptap().commands.focus();
    await until(() => document.querySelector('.zre-dock') !== null);
    await pause(COUNTS_DELAY_MS);

    expect(button('More options')).toBeNull();
    expect(document.querySelector('.zre-counts')).toBeNull();
  });
});
