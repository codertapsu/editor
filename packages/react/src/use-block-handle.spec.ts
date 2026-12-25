// The code of the grip that drags blocks (use-block-handle.tsx): a chunk of
// its own, asked for as a grip is first needed. By touch that is as the text
// is written in, with a mouse as one first moves over it. A load that failed
// is asked for again the next time. What a grip does is the browser's to
// show: apps/e2e/tests/block-handle.spec.ts, and -touch.spec.ts.
import type { Editor, JSONContent } from '@tiptap/core';
import { createElement } from 'react';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await pause(10);
  }
}

const doc: JSONContent = {
  type: 'doc',
  content: ['Một', 'Hai'].map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
};

describe('the code of the grip that drags blocks', () => {
  /** How often it was asked for, and how often it fails yet, as offline. */
  const chunk = { asked: 0, failures: 0 };
  let element: HTMLElement;
  let mounted: MountedEditor | null = null;

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    // Each test is a page of its own: what one of them loaded is not there for the next.
    vi.resetModules();
    Object.assign(chunk, { asked: 0, failures: 0 });
    vi.doMock('./block-handle.js', () => {
      chunk.asked += 1;
      if (chunk.failures > 0) {
        chunk.failures -= 1;
        throw new TypeError('Failed to fetch dynamically imported module');
      }
      const grip = (kind: string) => () => createElement('i', { 'data-grip': kind });

      return { BlockHandle: grip('mouse'), TouchBlockHandle: grip('touch') };
    });
    element = document.body.appendChild(document.createElement('div'));
  });

  afterEach(() => {
    mounted?.destroy();
    mounted = null;
    element.remove();
    vi.doUnmock('./block-handle.js');
    vi.restoreAllMocks();
  });

  /** A phone's pointer. */
  const touchScreen = () =>
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(pointer: coarse)',
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
  const mount = async (props: RichEditorProps = {}) => {
    const { mountEditor } = await import('./mount-editor.js');
    mounted = mountEditor(element, { defaultValue: doc, ...props });
    await until(() => mounted?.handle != null);

    return (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  };
  const grips = () => [...document.querySelectorAll('[data-grip]')].map((grip) => grip.getAttribute('data-grip'));
  const move = (pointerType: string) =>
    element
      .querySelector('.ProseMirror')!
      .dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { pointerType, buttons: 0 }));

  it('comes as the text is written in on a phone, and the grip goes with the focus', async () => {
    touchScreen();
    const editor = await mount();
    move('touch');
    await pause(50);
    expect(chunk.asked).toBe(0);

    editor.commands.focus();
    await until(() => grips().length > 0);
    expect(grips()).toEqual(['touch']);
    editor.commands.blur();
    await until(() => grips().length === 0);
    editor.commands.focus();
    await until(() => grips().length > 0);
    expect(chunk.asked).toBe(1);
  });

  it('that failed to load is asked for again as the text next takes the focus', async () => {
    touchScreen();
    chunk.failures = 1;
    const editor = await mount();
    editor.commands.focus();
    await until(() => chunk.asked === 1);
    await pause(50);
    expect(grips()).toEqual([]);

    editor.commands.blur();
    await until(() => !editor.view.hasFocus());
    await pause(20);
    editor.commands.focus();
    await until(() => grips().length > 0);
    expect(chunk.asked).toBe(2);
  });

  it('comes as a mouse first moves over the text, never for a finger there, and is asked for again after a failure', async () => {
    chunk.failures = 1;
    const editor = await mount();
    editor.commands.focus();
    move('touch');
    await pause(50);
    expect(chunk.asked).toBe(0);

    move('mouse');
    await until(() => chunk.asked === 1);
    await pause(50);
    expect(grips()).toEqual([]);
    move('mouse');
    await until(() => grips().length > 0);
    expect([grips(), chunk.asked]).toEqual([['mouse'], 2]);
  });

  it('is asked for nowhere it is not offered: in a comment, or a note that takes no edits', async () => {
    for (const props of [{ profile: 'comment' }, { readOnly: true }] as const) {
      const editor = await mount(props);
      editor.commands.focus();
      move('mouse');
      await pause(50);
      mounted?.destroy();
    }
    touchScreen();
    const editor = await mount({ profile: 'comment' });
    editor.commands.focus();
    await pause(50);

    expect(chunk.asked).toBe(0);
  });
});
