import { docStats } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/core';

import { COUNTS_DELAY_MS } from './editor/counts.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

// The counts are editor-core's: this spy only tells when they are counted.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, docStats: vi.fn(core.docStats) };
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
const counted = () => vi.mocked(docStats).mock.calls.length;
const VIETNAMESE: EditorHost = { i18n: { locale: () => 'vi', subscribe: () => () => undefined } };

describe('counts under the text', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    vi.mocked(docStats).mockClear();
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

  it("shows a note's words, characters and reading time inside its frame, quietly", async () => {
    await mount({ defaultValue: '<p>Một hai ba</p><p>bốn</p>' });
    await until(() => line() !== null);

    expect(line()).toBe('4 words · 14 characters · 1 min read');
    const footer = element.querySelector('.zre-counts')!;
    // Right after the frame, which makes room for it at its foot.
    expect(footer.previousElementSibling?.classList.contains('zre__content')).toBe(true);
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
      await mount({ defaultValue: '<p>Một hai</p>', profile });
      type(' ba');
      await pause(COUNTS_DELAY_MS * 2);

      expect(element.querySelector('.zre-counts')).toBeNull();
      expect(counted()).toBe(0);
      mounted?.destroy();
      vi.mocked(docStats).mockClear();
    }
  });
});
