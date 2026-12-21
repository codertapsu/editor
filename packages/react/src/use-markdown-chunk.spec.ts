import * as markdown from '@codertapsu/editor-core/markdown';
import type { Editor, JSONContent } from '@tiptap/core';

import { mountEditor } from './mount-editor.js';

/**
 * Markdown's actions failing to load the first time they are asked for, as
 * a chunk does when the connection drops: the module's mock throws once,
 * then gives the chunk itself, as a second request would.
 */
const chunk = vi.hoisted(() => ({ failures: 1 }));
vi.mock('./editor/markdown-actions.js', async (importOriginal) => {
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('Failed to fetch dynamically imported module');
  }

  return importOriginal();
});

/** Waits on real timers: React schedules its commits, and what a paste needs loads. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const t = (text: string): JSONContent => ({ type: 'text', text });
const p = (...texts: string[]): JSONContent =>
  texts.length > 0 ? { type: 'paragraph', content: texts.map(t) } : { type: 'paragraph' };
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

describe("Markdown's actions, when their chunk fails to load", () => {
  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  it('leave a paste as it went in, say nothing, and are asked for again by the next paste', async () => {
    const loader = vi.fn(() => Promise.resolve(markdown));
    const element = document.body.appendChild(document.createElement('div'));
    const mounted = mountEditor(element, { host: { markdown: loader } });
    const surface = () => element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror');
    const notice = () => element.querySelector('.zre__notice')?.textContent;
    const pasteText = (text: string) =>
      surface()?.dispatchEvent(
        Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
          clipboardData: { types: ['text/plain'], getData: (type: string) => (type === 'text/plain' ? text : '') },
        }),
      );
    try {
      await until(() => Boolean(mounted.handle) && surface() !== null);

      pasteText('# First');
      await until(() => loader.mock.calls.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(chunk.failures).toBe(0);
      expect(mounted.handle?.getJSON()).toMatchObject(doc(p('# First')));
      expect(notice()).toBe('');

      pasteText('\n# Second');
      await until(() => notice() === 'Pasted as Markdown.');
      expect(loader).toHaveBeenCalledTimes(2);
      expect(mounted.handle?.getJSON()).toMatchObject(
        doc(p('# First'), { type: 'heading', attrs: { level: 1 }, content: [t('Second')] }, p()),
      );
    } finally {
      mounted.destroy();
      element.remove();
    }
  });
});
