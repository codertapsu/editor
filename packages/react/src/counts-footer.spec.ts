import { docStats, textStats } from '@codertapsu/editor-core';
import type { Editor, JSONContent } from '@tiptap/core';

import { COUNTS_DELAY_MS } from './editor/counts.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

// The counts are editor-core's, a text block at a time: this spy only tells when one is counted.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, textStats: vi.fn(core.textStats) };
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

  it('shows a soft limit from 80% of it, and how far over it the text went', async () => {
    const handle = await mount({ profile: 'comment', characterLimit: 10 });
    type('abcdefg');
    await pause(COUNTS_DELAY_MS * 2);
    // Under 80%: nothing shows, and the frame keeps its size.
    expect(counter()).toBeNull();
    expect(element.querySelector('.zre-counts--shown')).toBeNull();

    type('h');
    await until(() => counter()?.textContent === '8/10');
    expect(counter()?.classList.contains('zre-counts__limit--over')).toBe(false);
    expect(element.querySelector('.zre-counts--shown')).not.toBeNull();
    expect(element.querySelector('.zre-counts__line')).toBeNull();

    // At the limit is not over it.
    type('ij');
    await until(() => counter()?.textContent === '10/10');
    expect(counter()?.classList.contains('zre-counts__limit--over')).toBe(false);

    type('k');
    await until(() => counter()?.classList.contains('zre-counts__limit--over') === true);
    expect(counter()?.querySelector('[aria-hidden="true"]')?.textContent).toBe('−1');
    expect(counter()?.querySelector('.zre-visually-hidden')?.textContent).toBe('1 character over the limit');

    // Soft: what goes over is kept, and the host reads the count.
    type('lm');
    await until(() => counter()?.querySelector('[aria-hidden="true"]')?.textContent === '−3');
    expect(counter()?.querySelector('.zre-visually-hidden')?.textContent).toBe('3 characters over the limit');
    expect(tiptap().getText()).toBe('abcdefghijklm');
    expect(handle.characterCount()).toBe(13);
  });

  it('speaks only when the text crosses a threshold, not on every character', async () => {
    await mount({ profile: 'comment', characterLimit: 10, defaultValue: '<p>abcdef</p>' });
    await until(() => element.querySelector('.zre-counts') !== null);
    // There from the start, so that what it says is heard; silent for what the text held then.
    expect(spoken()).toBe('');

    type('gh');
    await until(() => spoken() === '8/10');
    type('i');
    await until(() => counter()?.textContent === '9/10');
    await pause(50);
    expect(spoken()).toBe('8/10');

    type('jk');
    await until(() => spoken() === '1 character over the limit');
    type('l');
    await until(() => counter()?.querySelector('[aria-hidden="true"]')?.textContent === '−2');
    await pause(50);
    expect(spoken()).toBe('1 character over the limit');

    // Back under the limit, then under 80% of it.
    tiptap().commands.deleteRange({ from: 10, to: 13 });
    await until(() => spoken() === '9/10');
    tiptap().commands.deleteRange({ from: 3, to: 10 });
    await until(() => spoken() === '2/10');
    expect(counter()).toBeNull();
  });

  it('says how far over in Vietnamese, the numbers written as Vietnamese writes them', async () => {
    await mount({ profile: 'description', characterLimit: 2000, host: VIETNAMESE });
    type('a'.repeat(2035));
    await until(() => spoken() === 'Vượt quá 35 ký tự');
    expect(counter()?.querySelector('[aria-hidden="true"]')?.textContent).toBe('−35');

    tiptap().commands.deleteRange({ from: 1, to: 86 });
    await until(() => counter()?.textContent === '1.950/2.000');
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
});
