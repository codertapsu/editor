import type { Editor, JSONContent } from '@tiptap/core';

import type { EditorHost } from './models/editor-host.model.js';
import type { HistoryProvider } from './models/history-provider.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProfile } from './models/rich-editor-profile.model.js';
import { mountEditor } from './mount-editor.js';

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

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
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
const VIETNAMESE: EditorHost = { i18n: { locale: () => 'vi', subscribe: () => () => undefined } };

describe('the shortcuts', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const button = (label: string): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const editor = (): Editor =>
    (element.querySelector('.ProseMirror') as unknown as { editor: Editor } | null)?.editor as Editor;
  const dialog = (name: string): HTMLElement | null => document.querySelector(`[role="dialog"][aria-label="${name}"]`);
  /**
   * The sheet named `name` is open and has taken focus, which it does once it
   * is drawn: the shortcuts' chunk loads first, so that comes after the press.
   */
  const opened = (name: string): boolean => dialog(name)?.contains(document.activeElement) === true;
  const item = (id: string): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>(`[data-item="${id}"]`);
  /** Each row of a list: its name, then the keys or examples it shows. */
  const rows = (within: ParentNode | null): string[][] =>
    Array.from(within?.querySelectorAll('.zre-shortcuts__row') ?? [], (row) => [
      row.querySelector('dt')?.textContent ?? '',
      ...Array.from(row.querySelectorAll('dd kbd, dd code'), (key) => key.textContent ?? ''),
    ]);
  const groups = (within: ParentNode | null): string[] =>
    Array.from(within?.querySelectorAll('.zre-shortcuts__name') ?? [], (name) => name.textContent ?? '');
  const focused = (): boolean => document.activeElement === element.querySelector('.ProseMirror');
  /** Presses a key in the text, as the keymaps read it here (Mod is Ctrl): whether something took it. */
  const press = (key: string, init: KeyboardEventInit = {}): boolean =>
    !editor().view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  /** Types into a field as a person does: React hears the input. */
  function fill(field: HTMLInputElement, value: string): void {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function mount(options: { profile?: RichEditorProfile; host?: EditorHost } = {}) {
    mounted = mountEditor(element, { defaultValue: DOC, profile: options.profile ?? 'note', host: options.host });
    await until(() => mounted?.handle != null);
  }
  async function openFromMore(id: string, more = 'More options'): Promise<void> {
    button(more)?.click();
    await until(() => item(id) !== null);
    item(id)?.click();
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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('with a mouse', () => {
    it('are offered in More on notes, the chord that opens them beside the entry', async () => {
      await mount();
      button('More options')?.click();
      await until(() => item('shortcuts') !== null);

      const entry = item('shortcuts');
      expect(entry?.querySelector('span')?.textContent).toBe('Keyboard shortcuts');
      expect(entry?.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('keyboard');
      expect(entry?.querySelector('kbd')?.textContent).toBe('Ctrl+/');
      expect(entry?.querySelector('kbd')?.getAttribute('aria-hidden')).toBe('true');
      expect(entry?.getAttribute('aria-keyshortcuts')).toBe('Control+/');
      expect(item('typing-tips')).toBeNull();

      mounted?.destroy();
      await mount({ profile: 'comment' });
      expect(button('More options')).toBeNull();
    });

    it('come last in More, after the outline, Markdown and version history', async () => {
      const history: HistoryProvider = { list: () => Promise.resolve([]), load: () => Promise.resolve(null) };
      // As an app lends Markdown: More offers a note as Markdown with it.
      const markdown: EditorHost['markdown'] = () => import('@codertapsu/editor-core/markdown');
      const titled: JSONContent = {
        type: 'doc',
        content: [{ type: 'heading', attrs: { level: 1 }, content: [text('Title')] }, p('Words')],
      };
      mounted = mountEditor(element, { defaultValue: titled, profile: 'note', host: { history, markdown } });
      await until(() => mounted?.handle != null);
      button('More options')?.click();
      await until(() => item('outline') !== null && item('shortcuts') !== null);

      const order = Array.from(document.querySelectorAll('[data-item]'), (entry) => entry.getAttribute('data-item'));
      expect(order).toEqual(['find', 'outline', 'markdown-copy', 'markdown-download', 'history', 'shortcuts']);
    });

    it('list every shortcut by group, with the keys as this platform names them, focus in the search', async () => {
      await mount();
      await openFromMore('shortcuts');
      await until(() => opened('Keyboard shortcuts'));
      const sheet = dialog('Keyboard shortcuts');

      expect(groups(sheet)).toEqual(['Text', 'Blocks', 'Lists', 'Moving around', 'Links', 'Tables']);
      const all = rows(sheet);
      expect(all).toContainEqual(['Bold', 'Ctrl+B', '**…**']);
      expect(all).toContainEqual(['Redo', 'Ctrl+Shift+Z', 'Ctrl+Y']);
      expect(all).toContainEqual(['Heading 1', 'Ctrl+Alt+1', '#', 'Space']);
      expect(all).toContainEqual(['Divider', '---']);
      expect(all).toContainEqual(['Move block up', 'Alt+Shift+↑']);
      expect(all).toContainEqual(['Next cell', 'Tab']);
      // One row an action, every shortcut of the table on one.
      expect(all).toHaveLength(31);
      expect(document.activeElement).toBe(sheet?.querySelector('input[type="search"]'));
      expect(sheet?.querySelector('input[type="search"]')?.getAttribute('placeholder')).toBe('Search shortcuts');
      // The dock waits, as for every sheet.
      expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(true);
    });

    it("show Apple's symbols on Apple's devices", async () => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
      await mount();
      await openFromMore('shortcuts');
      await until(() => opened('Keyboard shortcuts'));

      expect(rows(dialog('Keyboard shortcuts'))).toContainEqual(['Redo', '⇧⌘Z', '⌘Y']);
    });

    it('filter as the search is typed, by name or keys, accents and case aside, and say when none matches', async () => {
      await mount({ host: VIETNAMESE });
      await openFromMore('shortcuts', 'Tuỳ chọn khác');
      await until(() => opened('Phím tắt'));
      const sheet = dialog('Phím tắt');
      const search = sheet?.querySelector<HTMLInputElement>('input[type="search"]') as HTMLInputElement;
      const status = sheet?.querySelector('[role="status"]');
      expect(status?.textContent).toBe('');

      fill(search, 'GACH');
      await until(() => rows(sheet).length === 2);
      expect(rows(sheet)).toEqual([
        ['Gạch chân', 'Ctrl+U'],
        ['Gạch ngang', 'Ctrl+Shift+S', '~~…~~'],
      ]);
      expect(groups(sheet)).toEqual(['Văn bản']);

      fill(search, 'gach NGANG');
      await until(() => rows(sheet).length === 1);
      expect(rows(sheet)).toEqual([['Gạch ngang', 'Ctrl+Shift+S', '~~…~~']]);

      fill(search, 'ctrl b');
      await until(() => rows(sheet).length === 2);
      expect(rows(sheet)).toEqual([
        ['In đậm', 'Ctrl+B'],
        ['Trích dẫn', 'Ctrl+Shift+B'],
      ]);

      fill(search, 'không có');
      await until(() => rows(sheet).length === 0);
      expect(status?.textContent).toBe('Không có phím tắt nào khớp.');
    });

    it('open with Mod-/ from the text, which gets focus back as they close', async () => {
      await mount();
      editor().view.focus();
      expect(press('/', { ctrlKey: true })).toBe(true);
      await until(() => opened('Keyboard shortcuts'));
      expect(focused()).toBe(false);

      dialog('Keyboard shortcuts')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await until(() => dialog('Keyboard shortcuts') === null);
      await until(focused);

      // Where none are offered, the key is left alone.
      mounted?.destroy();
      await mount({ profile: 'comment' });
      editor().view.focus();
      expect(press('/', { ctrlKey: true })).toBe(false);
      expect(dialog('Keyboard shortcuts')).toBeNull();
    });
  });

  describe('by touch', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(pointer: coarse)',
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }));
    });

    it('are the typing tips: the typed shortcuts only, each with an example of its name', async () => {
      await mount({ host: VIETNAMESE });
      editor().commands.focus(1);
      await until(() => button('Tuỳ chọn khác') !== null);
      button('Tuỳ chọn khác')?.click();
      await until(() => item('typing-tips') !== null);
      expect(item('shortcuts')).toBeNull();
      expect(item('typing-tips')?.textContent).toBe('Mẹo gõ nhanh');
      expect(item('typing-tips')?.hasAttribute('aria-keyshortcuts')).toBe(false);
      item('typing-tips')?.click();
      await until(() => opened('Mẹo gõ nhanh'));
      const sheet = dialog('Mẹo gõ nhanh');

      expect(groups(sheet)).toEqual(['Văn bản', 'Khối', 'Danh sách']);
      expect(rows(sheet)).toEqual([
        ['In đậm', '**In đậm**'],
        ['In nghiêng', '*In nghiêng*'],
        ['Gạch ngang', '~~Gạch ngang~~'],
        ['Mã trong dòng', '`Mã trong dòng`'],
        ['Tô nền', '==Tô nền=='],
        ['Tiêu đề 1', '# Tiêu đề 1'],
        ['Tiêu đề 2', '## Tiêu đề 2'],
        ['Tiêu đề 3', '### Tiêu đề 3'],
        ['Trích dẫn', '> Trích dẫn'],
        ['Khối mã', '``` Khối mã'],
        ['Đường kẻ', '---'],
        ['Danh sách chấm', '- Danh sách chấm'],
        ['Danh sách số', '1. Danh sách số'],
        ['Danh sách việc cần làm', '[ ] Danh sách việc cần làm'],
      ]);
      // Nothing to choose: focus on the tips, so the keyboard stays down.
      expect(document.activeElement).toBe(sheet?.querySelector('.zre-shortcuts--tips'));

      sheet?.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click();
      await until(() => dialog('Mẹo gõ nhanh') === null);
      await until(focused);
    });

    it('come last in More, after Find, the outline, Info and version history', async () => {
      const history: HistoryProvider = { list: () => Promise.resolve([]), load: () => Promise.resolve(null) };
      const titled: JSONContent = {
        type: 'doc',
        content: [{ type: 'heading', attrs: { level: 1 }, content: [text('Title')] }, p('Words')],
      };
      mounted = mountEditor(element, { defaultValue: titled, profile: 'note', host: { history } });
      await until(() => mounted?.handle != null);
      editor().commands.focus(1);
      await until(() => button('More options') !== null);
      button('More options')?.click();
      await until(() => item('outline') !== null && item('typing-tips') !== null);

      const order = Array.from(document.querySelectorAll('[data-item]'), (entry) => entry.getAttribute('data-item'));
      expect(order).toEqual(['find', 'outline', 'info', 'history', 'typing-tips']);
    });
  });

  // Last in the file: each test starts the modules afresh, to ask for the chunk anew.
  describe('as their chunk loads', () => {
    /** Mounts from fresh modules, which have not asked for the shortcuts' chunk yet. */
    async function mountAfresh(): Promise<void> {
      const fresh = await import('./mount-editor.js');
      mounted = fresh.mountEditor(element, { defaultValue: DOC, profile: 'note' });
      await until(() => mounted?.handle != null);
    }
    const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

    afterEach(() => {
      vi.doUnmock('./shortcuts-chunk.js');
      vi.doUnmock('./editor/shortcuts.js');
    });

    it('are loaded only as they first open, and asked for again after a load that failed', async () => {
      vi.resetModules();
      const loads = { count: 0, table: 0 };
      vi.doMock('./shortcuts-chunk.js', (importOriginal) => {
        loads.count += 1;
        if (loads.count === 1) {
          // Offline, say: the chunk never came.
          throw new Error('offline');
        }
        return importOriginal();
      });
      vi.doMock('./editor/shortcuts.js', (importOriginal) => {
        loads.table += 1;
        return importOriginal();
      });
      await mountAfresh();
      // The toolbar shows its chords, and More offers them, the chord beside:
      // nothing else of them is here yet, the table with their names neither.
      expect(button('Bold')?.getAttribute('aria-keyshortcuts')).toBe('Control+B');
      button('More options')?.click();
      await until(() => item('shortcuts') !== null);
      expect(loads).toEqual({ count: 0, table: 0 });

      item('shortcuts')?.click();
      await until(() => loads.count === 1);
      await settled();
      expect(dialog('Keyboard shortcuts')).toBeNull();

      // Mod-/ asks again, and the list opens.
      editor().view.focus();
      expect(press('/', { ctrlKey: true })).toBe(true);
      await until(() => opened('Keyboard shortcuts'));
      expect(loads).toEqual({ count: 2, table: 1 });
      expect(rows(dialog('Keyboard shortcuts'))).toHaveLength(31);
    });

    it('open nothing if the editor stops taking edits while they load', async () => {
      vi.resetModules();
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let loaded = false;
      vi.doMock('./shortcuts-chunk.js', async (importOriginal) => {
        await held;
        const chunk = await importOriginal();
        loaded = true;
        return chunk;
      });
      await mountAfresh();

      await openFromMore('shortcuts');
      mounted?.update({ readOnly: true });
      await until(() => !editor().isEditable);
      release();
      await until(() => loaded);
      await settled();
      // Nor later, as it takes edits again: that press was for then.
      mounted?.update({ readOnly: false });
      await until(() => editor().isEditable);
      await settled();
      expect(dialog('Keyboard shortcuts')).toBeNull();
    });
  });
});
