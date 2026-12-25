import type { Editor, JSONContent } from '@tiptap/core';
import type { Mock } from 'vitest';

import { documentHeadings } from './editor/contents.js';
import { outlineEntries } from './editor/outline.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProfile } from './models/rich-editor-profile.model.js';
import { mountEditor } from './mount-editor.js';

// Counted, to tell how often the outline reads the headings, and works its entries out.
vi.mock('./editor/contents.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./editor/contents.js')>();
  return { ...actual, documentHeadings: vi.fn(actual.documentHeadings) };
});
vi.mock('./editor/outline.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./editor/outline.js')>();
  return { ...actual, outlineEntries: vi.fn(actual.outlineEntries) };
});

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
const heading = (level: number, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: value ? [text(value)] : [],
});

/** Headings at each level, one untitled, one in a closed section and one in a tab not showing. */
const DOC: JSONContent = {
  type: 'doc',
  content: [
    heading(1, 'Tour'),
    p('Intro'),
    heading(2, 'Lists'),
    p('One'),
    heading(2, ''),
    {
      type: 'details',
      attrs: { open: false },
      content: [
        { type: 'detailsSummary', content: [text('Folded')] },
        { type: 'detailsContent', content: [heading(3, 'Inside')] },
      ],
    },
    {
      type: 'tabs',
      content: [
        { type: 'tab', content: [{ type: 'tabTitle', content: [text('First')] }, p('a')] },
        { type: 'tab', content: [{ type: 'tabTitle', content: [text('Second')] }, heading(2, 'Tabbed')] },
      ],
    },
    p('End'),
  ],
};

/** A ResizeObserver that reports the width it is told: jsdom lays nothing out. */
class FakeResizeObserver {
  static width = 0;
  static readonly all = new Set<FakeResizeObserver>();
  private readonly targets: Element[] = [];

  constructor(private readonly callback: ResizeObserverCallback) {}

  static resize(width: number): void {
    FakeResizeObserver.width = width;
    FakeResizeObserver.all.forEach((observer) => observer.report());
  }

  observe(target: Element): void {
    this.targets.push(target);
    FakeResizeObserver.all.add(this);
    this.report();
  }

  unobserve(target: Element): void {
    this.targets.splice(this.targets.indexOf(target), 1);
  }

  disconnect(): void {
    FakeResizeObserver.all.delete(this);
  }

  private report(): void {
    this.callback(
      this.targets.map(
        (target) => ({ target, contentRect: { width: FakeResizeObserver.width } }) as ResizeObserverEntry,
      ),
      this as unknown as ResizeObserver,
    );
  }
}

describe('the outline', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  const scrolled = vi.fn<(options?: ScrollIntoViewOptions) => void>();

  const button = (label: string): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const editor = (): Editor =>
    (element.querySelector('.ProseMirror') as unknown as { editor: Editor } | null)?.editor as Editor;
  const sheet = (): HTMLElement | null => document.querySelector('[role="dialog"][aria-label="Outline"]');
  const panel = (): HTMLElement | null => element.querySelector('nav.zre-outline[aria-label="Outline"]');
  /**
   * The sheet is open and has taken focus, which it does once it is drawn:
   * the outline's chunk loads first, so that comes after the press.
   */
  const sheetOpen = (): boolean => sheet()?.contains(document.activeElement) === true;
  const entry = (name: string, within: ParentNode = document): HTMLButtonElement | undefined =>
    Array.from(within.querySelectorAll<HTMLButtonElement>('.zre-outline__entry')).find(
      (found) => found.textContent === name,
    );
  const names = (within: ParentNode | null): (string | null)[] =>
    Array.from(within?.querySelectorAll('.zre-outline__entry') ?? [], (found) => found.textContent);
  /** Where the heading reading `value` starts. */
  const headingAt = (value: string): number =>
    documentHeadings(editor().state.doc).find((found) => found.text === value)?.pos ?? -1;
  /** The elements scrolled into view, in order. */
  const scrolledTo = (): Element[] => scrolled.mock.contexts as Element[];
  const focused = (): boolean => document.activeElement === element.querySelector('.ProseMirror');

  async function mount(options: { doc?: JSONContent; profile?: RichEditorProfile; width?: number } = {}) {
    FakeResizeObserver.resize(options.width ?? 800);
    mounted = mountEditor(element, { defaultValue: options.doc ?? DOC, profile: options.profile ?? 'note' });
    await until(() => mounted?.handle != null);
  }
  async function chooseOutline(): Promise<void> {
    button('More options')?.click();
    await until(() => document.querySelector('[data-item="outline"]') !== null);
    document.querySelector<HTMLButtonElement>('[data-item="outline"]')?.click();
  }

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
    Element.prototype.scrollIntoView = scrolled;
    // What a browser says of a section's content while it is closed (hidden): Tiptap's
    // sections read it to keep a selection out of content that does not show.
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement) {
        return this.isConnected && !this.closest('[hidden]') ? this.ownerDocument.body : null;
      },
    });
  });

  afterAll(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
  });

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    scrolled.mockClear();
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('is offered in More on notes, while the document has a heading', async () => {
    await mount({ doc: { type: 'doc', content: [p('No headings yet')] } });
    // More lists the other tools.
    button('More options')?.click();
    await until(() => document.querySelector('[data-item]') !== null);
    expect(document.querySelector('[data-item="outline"]')).toBeNull();
    document.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click();
    await until(() => document.querySelector('[data-item]') === null);

    mounted?.handle?.insertContent(heading(2, 'Now one'));
    button('More options')?.click();
    await until(() => document.querySelector('[data-item="outline"]') !== null);
    expect(document.querySelector('[data-item="outline"]')?.textContent).toBe('Outline');
    expect(document.querySelector('[data-item="outline"] [data-icon]')?.getAttribute('data-icon')).toBe('toc');

    mounted?.destroy();
    await mount({ profile: 'comment' });
    expect(element.querySelector('h1')?.textContent).toBe('Tour');
    expect(button('More options')).toBeNull();
  });

  describe('on a narrow editor', () => {
    it('is a sheet over the page, the dock out of reach, the headings indented by level, an untitled one named', async () => {
      await mount();
      await chooseOutline();
      await until(sheetOpen);

      expect(names(sheet())).toEqual(['Tour', 'Lists', 'Untitled heading', 'Inside', 'Tabbed']);
      // Nested as a table of contents nests them.
      const tour = entry('Tour')?.closest('li');
      expect(names(tour?.querySelector('ol') ?? null)).toEqual(['Lists', 'Untitled heading', 'Inside', 'Tabbed']);
      expect(
        entry('Untitled heading')?.parentElement?.querySelector(':scope > ol .zre-outline__entry')?.textContent,
      ).toBe('Inside');
      expect(entry('Untitled heading')?.hasAttribute('data-untitled')).toBe(true);
      expect(entry('Lists')?.hasAttribute('data-untitled')).toBe(false);
      expect(panel()).toBeNull();
      expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(true);
      expect(document.activeElement).toBe(entry('Tour'));
    });

    it('goes to a heading while it was being edited: the section opened, the caret at its start, focus', async () => {
      await mount();
      editor().commands.focus(headingAt('Lists') + 3);
      await until(focused);
      await chooseOutline();
      await until(sheetOpen);
      // The caret is in "Lists": the sheet marks it, and starts there.
      expect(entry('Lists')?.getAttribute('aria-current')).toBe('location');
      expect(document.activeElement).toBe(entry('Lists'));
      // The sheet brought that entry into its own view.
      expect(scrolledTo()).toEqual([entry('Lists')]);
      scrolled.mockClear();

      entry('Inside')?.click();
      await until(() => sheet() === null && focused());
      expect(editor().state.selection.from).toBe(headingAt('Inside') + 1);
      expect(editor().getJSON().content?.[5]?.attrs?.['open']).toBe(true);
      expect(scrolledTo()).toEqual([editor().view.nodeDOM(headingAt('Inside'))]);
      // Opening it was one step: Undo closes it, the caret back where it was.
      editor().commands.undo();
      expect(editor().getJSON().content?.[5]?.attrs?.['open']).toBe(false);
      expect(editor().state.selection.from).toBe(headingAt('Lists') + 3);
    });

    it('goes to a heading while it was not, the caret and focus staying away: a tab not showing is chosen', async () => {
      await mount();
      const selection = editor().state.selection;
      expect(focused()).toBe(false);
      await chooseOutline();
      await until(sheetOpen);
      scrolled.mockClear();

      entry('Tabbed')?.click();
      await until(() => sheet() === null);
      expect(editor().state.selection.eq(selection)).toBe(true);
      expect(element.querySelector('.zre-tab--active')?.textContent).toBe('SecondTabbed');
      expect(scrolledTo()).toEqual([editor().view.nodeDOM(headingAt('Tabbed'))]);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(focused()).toBe(false);
    });

    it('moves the selection, focus staying away, when it is in the same tabs block, which shows its tab', async () => {
      await mount();
      let inFirst = -1;
      editor().state.doc.descendants((node, pos) => {
        if (node.type.name === 'paragraph' && node.textContent === 'a') {
          inFirst = pos + 1;
        }
      });
      editor().commands.setTextSelection(inFirst);
      await chooseOutline();
      await until(sheetOpen);

      entry('Tabbed')?.click();
      await until(() => sheet() === null);
      expect(editor().state.selection.from).toBe(headingAt('Tabbed') + 1);
      expect(element.querySelector('.zre-tab--active')?.textContent).toBe('SecondTabbed');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(focused()).toBe(false);
    });

    it('closed with nothing chosen, gives focus back only if the editor had it', async () => {
      await mount();
      await chooseOutline();
      await until(sheetOpen);
      sheet()?.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click();
      await until(() => sheet() === null);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(focused()).toBe(false);

      editor().commands.focus(headingAt('Tour') + 1);
      await until(focused);
      await chooseOutline();
      await until(sheetOpen);
      sheet()?.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click();
      await until(() => sheet() === null && focused());
      expect(editor().state.selection.from).toBe(headingAt('Tour') + 1);
    });
  });

  describe('with a finger', () => {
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

    it('is a sheet however wide the editor, and a tap while typing brings the caret and the keyboard', async () => {
      await mount({ width: 1200 });
      editor().commands.focus(headingAt('Tour') + 1);
      await until(() => button('More options') !== null);
      await chooseOutline();
      await until(sheetOpen);
      expect(panel()).toBeNull();
      // The sheet is in the keyboard's place: no dock meanwhile.
      expect(document.querySelector('.zre-dock')).toBeNull();

      entry('Lists')?.click();
      await until(() => sheet() === null && focused());
      expect(editor().state.selection.from).toBe(headingAt('Lists') + 1);
    });

    it('leaves the keyboard down when a block was selected whole: the selection and focus stay away', async () => {
      await mount({
        doc: { type: 'doc', content: [heading(1, 'Tour'), { type: 'horizontalRule' }, heading(2, 'Lists'), p()] },
      });
      editor().commands.focus();
      editor().commands.setNodeSelection(headingAt('Tour') + 6);
      // The divider's own row comes up; Back leads to the text row and More, the divider still selected.
      await until(() => editor().view.dom.getAttribute('inputmode') === 'none' && button('Back') !== null);
      button('Back')?.click();
      await until(() => button('More options') !== null);
      const selection = editor().state.selection;
      await chooseOutline();
      await until(sheetOpen);
      scrolled.mockClear();

      entry('Lists')?.click();
      await until(() => sheet() === null);
      expect(scrolledTo()).toEqual([editor().view.nodeDOM(headingAt('Lists'))]);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(editor().state.selection.eq(selection)).toBe(true);
      expect(focused()).toBe(false);
    });
  });

  describe('on a wide editor with a mouse', () => {
    it('is a panel at the text’s end, which More shows and hides, and Close closes', async () => {
      await mount({ width: 1200 });
      await chooseOutline();
      await until(() => panel() !== null);

      expect(sheet()).toBeNull();
      expect(element.querySelector('.zre')?.classList.contains('zre--outline')).toBe(true);
      expect(names(panel())).toEqual(['Tour', 'Lists', 'Untitled heading', 'Inside', 'Tabbed']);

      await chooseOutline();
      await until(() => panel() === null);
      expect(element.querySelector('.zre')?.classList.contains('zre--outline')).toBe(false);

      await chooseOutline();
      await until(() => panel() !== null);
      button('Close outline')?.click();
      await until(() => panel() === null);

      // Narrower than 1024px, the panel goes; the sheet is More's again.
      await chooseOutline();
      await until(() => panel() !== null);
      FakeResizeObserver.resize(1000);
      await until(() => panel() === null);
    });

    it('goes to a heading on a click: the caret at its start, focus, and the heading marked', async () => {
      await mount({ width: 1200 });
      await chooseOutline();
      await until(() => panel() !== null);

      entry('Inside', panel() ?? document)?.click();
      await until(focused);
      expect(editor().state.selection.from).toBe(headingAt('Inside') + 1);
      expect(editor().getJSON().content?.[5]?.attrs?.['open']).toBe(true);
      expect(scrolledTo()).toEqual([editor().view.nodeDOM(headingAt('Inside'))]);
      await until(() => entry('Inside', panel() ?? document)?.getAttribute('aria-current') === 'location');

      entry('Tabbed', panel() ?? document)?.click();
      await until(() => editor().state.selection.from === headingAt('Tabbed') + 1);
      expect(element.querySelector('.zre-tab--active')?.textContent).toBe('SecondTabbed');
      await until(() => entry('Tabbed', panel() ?? document)?.getAttribute('aria-current') === 'location');
      expect(panel()?.querySelectorAll('[aria-current]')).toHaveLength(1);
    });

    it('marks, with focus away, the last heading scrolled past', async () => {
      await mount({ width: 1200 });
      await chooseOutline();
      await until(() => panel() !== null);
      // Drawn as if scrolled: "Lists" just passed, the rest below.
      const tops: Record<string, number> = { Tour: -400, Lists: -20, '': 300 };
      for (const { pos, text: value } of documentHeadings(editor().state.doc)) {
        const dom = editor().view.nodeDOM(pos) as HTMLElement;
        const top = () => tops[value];
        dom.getClientRects = () =>
          (top() === undefined ? [] : [new DOMRect(0, top(), 10, 10)]) as unknown as DOMRectList;
        dom.getBoundingClientRect = () => new DOMRect(0, top() ?? 0, 10, 10);
      }

      window.dispatchEvent(new Event('scroll'));
      await until(() => entry('Lists', panel() ?? document)?.getAttribute('aria-current') === 'location');
      tops['Lists'] = 40;
      window.dispatchEvent(new Event('scroll'));
      await until(() => entry('Tour', panel() ?? document)?.getAttribute('aria-current') === 'location');
    });

    it('follows the document, read once per change, not per render nor per selection', async () => {
      await mount({ width: 1200 });
      await chooseOutline();
      await until(() => panel() !== null);
      const lists = headingAt('Lists');
      const read = documentHeadings as unknown as Mock;
      read.mockClear();

      editor().commands.setTextSelection(lists + 2);
      mounted?.update({ className: 'rendered-again' });
      await until(() => element.querySelector('.zre-host.rendered-again') !== null);
      expect(read).not.toHaveBeenCalled();

      // A word typed elsewhere: read once, and the entries stay as they were worked out.
      const listed = outlineEntries as unknown as Mock;
      listed.mockClear();
      editor().commands.insertContentAt(lists + 9, 'More ');
      expect(read).toHaveBeenCalledTimes(1);
      mounted?.update({ className: 'rendered-once-more' });
      await until(() => element.querySelector('.zre-host.rendered-once-more') !== null);
      expect(listed).not.toHaveBeenCalled();

      editor().commands.insertContentAt(lists + 6, ' and more');
      expect(read).toHaveBeenCalledTimes(2);
      await until(() => entry('Lists and more', panel() ?? document) !== undefined);

      // A document the host loads reports no change, and its headings show all the same.
      mounted?.handle?.setContent({ type: 'doc', content: [heading(1, 'Loaded'), p()] });
      await until(() => names(panel()).join() === 'Loaded');
    });
  });

  // Last in the file: each test starts the modules afresh, to ask for the chunk anew.
  describe('as its chunk loads', () => {
    /** Mounts from fresh modules, which have not asked for the outline's chunk yet. */
    async function mountAfresh(width: number): Promise<void> {
      const fresh = await import('./mount-editor.js');
      FakeResizeObserver.resize(width);
      mounted = fresh.mountEditor(element, { defaultValue: DOC, profile: 'note' });
      await until(() => mounted?.handle != null);
    }
    const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

    afterEach(() => {
      vi.doUnmock('./outline-chunk.js');
      vi.doUnmock('./editor/outline.js');
    });

    it('is loaded only as the outline first opens, and asked for again after a load that failed', async () => {
      vi.resetModules();
      const loads = { count: 0, outline: 0 };
      vi.doMock('./outline-chunk.js', (importOriginal) => {
        loads.count += 1;
        if (loads.count === 1) {
          // Offline, say: the chunk never came.
          throw new Error('offline');
        }
        return importOriginal();
      });
      vi.doMock('./editor/outline.js', (importOriginal) => {
        loads.outline += 1;
        return importOriginal();
      });
      await mountAfresh(800);
      // The headings are read, so More offers the outline: nothing else of it
      // is here yet, what goes to a heading neither.
      button('More options')?.click();
      await until(() => document.querySelector('[data-item="outline"]') !== null);
      expect(loads).toEqual({ count: 0, outline: 0 });

      document.querySelector<HTMLButtonElement>('[data-item="outline"]')?.click();
      await until(() => loads.count === 1);
      await settled();
      expect(sheet()).toBeNull();

      await chooseOutline();
      await until(sheetOpen);
      expect(loads).toEqual({ count: 2, outline: 1 });
      expect(names(sheet())).toEqual(['Tour', 'Lists', 'Untitled heading', 'Inside', 'Tabbed']);
    });

    it('opens once for presses that come while it loads', async () => {
      vi.resetModules();
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.doMock('./outline-chunk.js', async (importOriginal) => {
        await held;
        return importOriginal();
      });
      await mountAfresh(1200);

      await chooseOutline();
      await chooseOutline();
      release();
      await until(() => panel() !== null);
      // The second press neither closed it again nor opened another.
      await settled();
      expect(element.querySelectorAll('nav.zre-outline')).toHaveLength(1);
    });

    it('opens nothing if the editor stops taking edits while it loads', async () => {
      vi.resetModules();
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let loaded = false;
      vi.doMock('./outline-chunk.js', async (importOriginal) => {
        await held;
        const chunk = await importOriginal();
        loaded = true;
        return chunk;
      });
      await mountAfresh(800);

      await chooseOutline();
      mounted?.update({ readOnly: true });
      await until(() => !editor().isEditable);
      release();
      await until(() => loaded);
      await settled();
      // Nor later, as it takes edits again: that press was for then.
      mounted?.update({ readOnly: false });
      await until(() => editor().isEditable);
      await settled();
      expect(sheet()).toBeNull();
    });
  });
});
