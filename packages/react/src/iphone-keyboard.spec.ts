import type { Editor } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React's commits, the keyboard's measurements. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('the text and its toolbar as the keyboard comes up, by touch', () => {
  let mounted: MountedEditor | null = null;
  const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(pointer: coarse)',
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    Object.assign(viewport, { height: 844, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  });

  afterEach(() => {
    mounted?.destroy();
    mounted = null;
    vi.restoreAllMocks();
    document.body.replaceChildren();
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
  });

  const onAn = (device: 'iPhone' | 'Linux armv8l') => vi.spyOn(navigator, 'platform', 'get').mockReturnValue(device);
  const dock = () => document.querySelector('.zre-dock');
  const mount = async (box: HTMLElement = document.body, props: Partial<RichEditorProps> = {}): Promise<Editor> => {
    const element = box.appendChild(document.createElement('div'));
    mounted = mountEditor(element, { host: {}, profile: 'note', ...props });
    await until(() => mounted?.handle != null);

    return (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  };
  const bottom = (editor: Editor) =>
    (editor.view.someProp('scrollMargin') as unknown as { bottom: number } | undefined)?.bottom;
  /** The keyboard comes up, 328px of the screen's 844. */
  const keyboardUp = async (editor: Editor) => {
    editor.commands.focus('end');
    await until(() => dock() !== null);
    viewport.height = 516;
    viewport.dispatchEvent(new Event('resize'));
    await until(() => dock()?.getAttribute('data-keyboard') === 'open');
  };

  describe('the room kept under the caret', () => {
    const DOCK = 56 + 24;

    it('is the dock’s alone where an iPhone’s page scrolls itself: ProseMirror leaves the keyboard out already', async () => {
      onAn('iPhone');
      const editor = await mount();
      await keyboardUp(editor);
      // It is that before the keyboard comes up too: once it is up, and counted.
      await new Promise((resolve) => setTimeout(resolve, 250));

      expect(bottom(editor)).toBe(DOCK);
    });

    it('is the keyboard’s too in a box of the app’s that scrolls, which reaches behind it', async () => {
      onAn('iPhone');
      const box = document.body.appendChild(document.createElement('div'));
      box.style.overflowY = 'auto';
      Object.defineProperties(box, { scrollHeight: { value: 2000 }, clientHeight: { value: 844 } });
      const editor = await mount(box);
      await keyboardUp(editor);

      await until(() => bottom(editor) === 328 + DOCK);
    });

    it.each(['iPhone', 'Linux armv8l'] as const)(
      'is never the keyboard’s in a dialog, which makes room for it: %s',
      async (device) => {
        onAn(device);
        const box = document.body.appendChild(document.createElement('div'));
        box.setAttribute('aria-modal', 'true');
        // Up as the editor opens: a comment begun from the text.
        viewport.height = 516;
        const editor = await mount(box);
        editor.commands.focus('end');
        viewport.dispatchEvent(new Event('resize'));
        await new Promise((resolve) => setTimeout(resolve, 250));

        expect(bottom(editor)).toBe(DOCK);
      },
    );

    it('is as it was anywhere else', async () => {
      onAn('Linux armv8l');
      const editor = await mount();
      await keyboardUp(editor);

      await until(() => bottom(editor) === 328 + DOCK);
    });
  });

  describe('autoFocus', () => {
    const DEVICES = ['iPhone', 'Linux armv8l'] as const;
    const mountFocused = async () => {
      const editor = await mount(document.body, { autoFocus: true });
      await new Promise((resolve) => setTimeout(resolve, 50));

      return document.activeElement === editor.view.dom;
    };

    it.each(DEVICES)('puts the caret in the text: %s', async (device) => {
      onAn(device);

      expect(await mountFocused()).toBe(true);
      expect(dock()).not.toBeNull();
    });

    it.each([
      ['a title being written', '<input />', false],
      ['a longer field', '<textarea></textarea>', false],
      ['a choice', '<select><option>Một</option></select>', false],
      ['the button that opened it', '<button>Viết</button>', true],
      ['a box to tick', '<input type="checkbox" />', true],
      ['another editor', '<div contenteditable="true" tabindex="0"></div>', true],
    ])(
      'leaves the focus with a field somebody is in, and takes it from anything else: %s',
      async (_what, html, takes) => {
        onAn('Linux armv8l');
        const holder = document.body.appendChild(document.createElement('div'));
        holder.innerHTML = html;
        (holder.firstElementChild as HTMLElement).focus();
        expect(document.activeElement).toBe(holder.firstElementChild);

        expect(await mountFocused()).toBe(takes);
      },
    );

    it.each([
      ['iPhone', false],
      ['Linux armv8l', true],
    ] as const)(
      'leaves a page nobody has touched yet alone on an iPhone, for the first tap: %s',
      async (device, takes) => {
        onAn(device);
        vi.spyOn(document, 'hasFocus').mockReturnValue(false);

        expect(await mountFocused()).toBe(takes);
      },
    );
  });
});
