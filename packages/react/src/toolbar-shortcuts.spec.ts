import type { Editor, JSONContent } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

// A toolbar button whose action a chord also does (chordsFor) shows the
// chord in its tooltip and names every chord in aria-keyshortcuts, through
// the shared helpers (formatKeys, ariaKeys). Its name, which the e2e tests
// find it by, stays as it was.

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

const p = (value: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text: value }] });
const DOC: JSONContent = {
  type: 'doc',
  content: [
    p('Words'),
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [p('One')] },
        { type: 'listItem', content: [p('Two')] },
      ],
    },
  ],
};

describe("the toolbars' buttons", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const button = (label: string): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const editor = (): Editor =>
    (element.querySelector('.ProseMirror') as unknown as { editor: Editor } | null)?.editor as Editor;
  /** Where the text of the textblock reading `value` starts. */
  const at = (value: string): number => {
    let found = -1;
    editor().state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === value) {
        found = pos + 1;
      }
      return found < 0;
    });
    return found;
  };

  async function mount() {
    mounted = mountEditor(element, { defaultValue: DOC, profile: 'note' });
    await until(() => mounted?.handle != null);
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
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("show the chord in the dock's tooltips and aria-keyshortcuts, the names as they were", async () => {
    await mount();
    const bold = button('Bold');
    expect(bold?.getAttribute('title')).toBe('Bold (Ctrl+B)');
    expect(bold?.getAttribute('aria-keyshortcuts')).toBe('Control+B');
    expect(button('Redo')?.getAttribute('aria-keyshortcuts')).toBe('Control+Shift+Z Control+Y');
    expect(button('Redo')?.getAttribute('title')).toBe('Redo (Ctrl+Shift+Z)');
    expect(button('Link')?.getAttribute('title')).toBe('Link (Ctrl+K)');
    expect(button('Bulleted list')?.getAttribute('aria-keyshortcuts')).toBe('Control+Shift+8');
    // No chord, nothing added.
    expect(button('Insert')?.getAttribute('title')).toBe('Insert');
    expect(button('Insert')?.hasAttribute('aria-keyshortcuts')).toBe(false);
    // Tab indents a list item; out of a list, it moves focus on.
    editor().commands.setTextSelection(at('Words'));
    await until(() => button('Indent')?.getAttribute('title') === 'Indent');
    expect(button('Indent')?.hasAttribute('aria-keyshortcuts')).toBe(false);
    editor().commands.setTextSelection(at('Two'));
    await until(() => button('Indent')?.getAttribute('title') === 'Indent (Tab)');
    expect(button('Outdent')?.getAttribute('aria-keyshortcuts')).toBe('Shift+Tab');

    button('Block type')?.click();
    await until(() => button('Heading 1') !== null);
    expect(button('Heading 1')?.getAttribute('title')).toBe('Heading 1 (Ctrl+Alt+1)');
    expect(button('Align center')?.getAttribute('aria-keyshortcuts')).toBe('Control+Shift+E');
    expect(button('Move block up')?.getAttribute('aria-keyshortcuts')).toBe('Alt+Shift+ArrowUp');
  });

  it("show them on the selection's toolbar too", async () => {
    await mount();
    editor().view.focus();
    editor().commands.setTextSelection({ from: at('Words'), to: at('Words') + 5 });
    const toolbar = (): HTMLElement | null => document.querySelector('[role="toolbar"][aria-label="Format selection"]');
    await until(() => toolbar()?.querySelector('button[aria-label="Bold"]') != null);

    const bold = toolbar()?.querySelector('button[aria-label="Bold"]');
    expect(bold?.getAttribute('title')).toBe('Bold (Ctrl+B)');
    expect(bold?.getAttribute('aria-keyshortcuts')).toBe('Control+B');
    expect(toolbar()?.querySelector('button[aria-label="Link"]')?.getAttribute('aria-keyshortcuts')).toBe('Control+K');
    // Its block types, as the dock's.
    toolbar()?.querySelector<HTMLButtonElement>('button[aria-label="Turn into: Text"]')?.click();
    await until(() => toolbar()?.querySelector('button[aria-label="Heading 1"]') != null);
    expect(toolbar()?.querySelector('button[aria-label="Heading 1"]')?.getAttribute('title')).toBe(
      'Heading 1 (Ctrl+Alt+1)',
    );
    expect(toolbar()?.querySelector('button[aria-label="Callout"]')?.hasAttribute('aria-keyshortcuts')).toBe(false);
  });

  it("show Apple's symbols on Apple's devices", async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('iPad');
    await mount();

    expect(button('Bold')?.getAttribute('title')).toBe('Bold (⌘B)');
    expect(button('Bold')?.getAttribute('aria-keyshortcuts')).toBe('Meta+B');
    expect(button('Redo')?.getAttribute('title')).toBe('Redo (⇧⌘Z)');
  });
});
