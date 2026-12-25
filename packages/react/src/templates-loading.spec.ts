// The template sheet loads the first time it opens (use-templates.tsx). Here
// its chunk fails to load once, as it would offline: the editor says so in
// its notice, lets go of the place it was opened at (from "/", what was
// typed for it goes, as every "/" command's does), and the next press loads
// it, the dock out of reach while it comes.
import type { Editor, JSONContent } from '@tiptap/core';

import type { EditorTemplates } from './models/editor-templates.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** How the sheet's chunk loads: the loads that fail next, one held until the spec lets it go, and how many were asked for. */
const chunk = vi.hoisted(() => ({ failures: 0, held: null as Promise<void> | null, asked: 0 }));

vi.mock('./mobile/template-sheet.js', async (importOriginal) => {
  chunk.asked += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('offline');
  }
  await chunk.held;

  return importOriginal();
});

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

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const UNAVAILABLE = "Couldn't open the templates. Check your connection and try again.";

describe('the template sheet, loaded the first time it opens', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  const templates: EditorTemplates = {
    list: () =>
      Promise.resolve([{ id: 'weekly', name: 'Weekly plan', content: { type: 'doc', content: [p('Monday')] } }]),
  };

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const dockButton = (label: string) =>
    element.querySelector<HTMLButtonElement>(`.zre-dock button[aria-label="${label}"]`);
  const sheet = (selector: string) => document.body.querySelector<HTMLElement>(selector);
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  const option = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (each) => each.textContent === 'Template',
    );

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
    document.body.querySelectorAll('.zre-sheet').forEach((left) => left.remove());
  });

  it('says so when it cannot load, leaving nothing stuck, and loads it on the next press, the dock out of reach meanwhile', async () => {
    chunk.failures = 1;
    mounted = mountEditor(element, {
      defaultValue: { type: 'doc', content: [p('Xem')] },
      host: { templates },
      profile: 'note',
    });
    await until(() => mounted?.handle != null);
    const editor = editorOf();
    editor.commands.setTextSelection(4);
    // The "/" list shows while the editor has focus.
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    editor.view.dispatch(editor.state.tr.insertText(' /temp'));
    await until(() => option() !== undefined);

    option()?.click();
    await until(() => notice() === UNAVAILABLE);
    // The "/temp" typed for it goes, as every "/" command's does; no sheet, and the dock takes presses again.
    expect(editor.state.doc.textContent).toBe('Xem ');
    expect(sheet('[role="dialog"]')).toBeNull();
    expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(false);
    expect(chunk.asked).toBe(1);

    let letGo: () => void = () => undefined;
    chunk.held = new Promise((resolve) => (letGo = resolve));
    dockButton('Insert')?.click();
    await until(() => sheet('[data-item="templates"]') !== null);
    sheet('[data-item="templates"]')?.click();
    await until(() => element.querySelector<HTMLElement>('.zre-dock')?.inert === true);
    expect(sheet('.zre-templates__body')).toBeNull();

    letGo();
    await until(() => sheet('.zre-templates__body') !== null);
    expect(chunk.asked).toBe(2);
  });
});
