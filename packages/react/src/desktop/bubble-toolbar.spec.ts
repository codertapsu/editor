import type { Editor } from '@tiptap/core';

import type { MountedEditor } from '../models/mounted-editor.model.js';
import { mountEditor } from '../mount-editor.js';

// The selection toolbar's menu (Tiptap's) looks at the selection again just
// after the editor takes focus, and decides once its delay is over, even when
// the editor has been destroyed in between. A destroyed editor's view is asked
// nothing then: a test's page may be gone by that time, and the question would
// fail the whole run.

/** Waits on real timers: React schedules its commits, Tiptap focuses in a frame. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('the selection toolbar', () => {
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
    document.body.replaceChildren();
  });

  it('asks nothing of the view of an editor destroyed as its text took focus', async () => {
    mounted = mountEditor(element, { defaultValue: '<p>Một hai ba</p>', profile: 'note' });
    await until(() => element.querySelector('.ProseMirror') !== null);
    const editor = (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
    const { view } = editor;
    editor.commands.setTextSelection({ from: 1, to: 4 });
    const focused = new Promise<void>((resolve) => {
      view.dom.addEventListener('focus', () => resolve(), { once: true });
    });
    editor.commands.focus();
    await focused;

    // The menu's look at the selection is on its way: the editor goes first.
    mounted.destroy();
    mounted = null;
    await until(() => editor.isDestroyed);
    const asked = vi.spyOn(view, 'hasFocus');
    // The look, then the menu's delay.
    await pause(400);
    expect(asked).not.toHaveBeenCalled();
  });
});
