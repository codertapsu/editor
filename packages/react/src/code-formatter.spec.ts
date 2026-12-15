import type { JSONContent } from '@tiptap/core';

import type { CodeFormatter } from './models/code-formatter.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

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

/** A JavaScript code block, not yet formatted, and nothing else: autoFocus puts the caret in it. */
const CODE: JSONContent = {
  type: 'doc',
  content: [
    { type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: 'const a={b:1}' }] },
  ],
};

describe("Beautify, with the host's code formatter", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const button = (label: string): HTMLButtonElement | null =>
    element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const code = (): string | null | undefined => element.querySelector('.ProseMirror pre')?.textContent;
  const notice = (): string | null | undefined => element.querySelector('.zre__notice')?.textContent;

  /** Mounts the editor with its caret in the code block, and opens the block's row in the dock. */
  async function openCodeRow(codeFormatter?: CodeFormatter): Promise<void> {
    mounted = mountEditor(element, {
      defaultValue: CODE,
      autoFocus: true,
      host: codeFormatter ? { codeFormatter } : {},
    });
    await until(() => button('Code block options') !== null);
    button('Code block options')?.click();
    await until(() => button('Language: JavaScript') !== null);
  }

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
  });

  it('is not offered when the host lends no formatter', async () => {
    await openCodeRow();

    expect(button('Copy code')).not.toBeNull();
    expect(button('Beautify code')).toBeNull();
  });

  it('is not offered for a language the formatter does not take', async () => {
    const canFormat = vi.fn((language: string) => language === 'typescript');
    const format = vi.fn<CodeFormatter['format']>();
    await openCodeRow({ canFormat, format });

    expect(canFormat).toHaveBeenCalledWith('javascript');
    expect(button('Beautify code')).toBeNull();
    expect(format).not.toHaveBeenCalled();
  });

  it('is not offered when canFormat throws, and the dock still draws its row', async () => {
    const format = vi.fn<CodeFormatter['format']>();
    await openCodeRow({
      canFormat: () => {
        throw new Error('broken');
      },
      format,
    });

    expect(button('Copy code')).not.toBeNull();
    expect(button('Beautify code')).toBeNull();
    expect(format).not.toHaveBeenCalled();
  });

  it("puts the formatter's code in the block, given the code and its language", async () => {
    const format = vi.fn<CodeFormatter['format']>(async () => ({ code: 'const a = { b: 1 };' }));
    await openCodeRow({ canFormat: (language) => language === 'javascript', format });

    button('Beautify code')?.click();
    await until(() => code() === 'const a = { b: 1 };');
    expect(format).toHaveBeenCalledExactlyOnceWith('const a={b:1}', 'javascript');
  });

  it.each<[string, CodeFormatter['format']]>([
    ['rejects', () => Promise.reject(new Error('offline'))],
    [
      'throws',
      () => {
        throw new Error('broken');
      },
    ],
  ])('reads a formatter that %s as one that could not load, and leaves the code', async (_, format) => {
    await openCodeRow({ canFormat: () => true, format });

    button('Beautify code')?.click();
    await until(() => notice() === "Couldn't load the formatter. Check your connection and try again.");
    expect(code()).toBe('const a={b:1}');
  });
});
