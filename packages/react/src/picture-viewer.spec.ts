import type { JSONContent } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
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

/** Long enough for the viewer's module, had it been asked for, to have opened it. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 30));

const address = (name: string) => `https://cdn.example.com/${name}.png`;
const image = (name: string, alt: string): JSONContent => ({ type: 'image', attrs: { src: address(name), alt } });

const UNSAFE = 'javascript:alert(1)';

/**
 * Four pictures the viewer shows, in this order: a mountain; a carousel's
 * lake and forest, a slide of text between them; and a night sky with no
 * description. And one it leaves out, whose address may not be loaded; and
 * a video, no picture.
 */
const DOCUMENT: JSONContent = {
  type: 'doc',
  content: [
    image('mountain', 'Núi'),
    { type: 'paragraph', content: [{ type: 'text', text: 'Một đoạn văn.' }] },
    {
      type: 'carousel',
      attrs: { aspect: '4:3' },
      content: [
        image('lake', 'Hồ'),
        { type: 'paragraph', content: [{ type: 'text', text: 'Trang chữ' }] },
        image('forest', 'Rừng'),
      ],
    },
    { type: 'image', attrs: { src: UNSAFE, alt: 'Không tải được' } },
    image('night', ''),
    { type: 'video', attrs: { src: 'https://cdn.example.com/clip.mp4' } },
  ],
};

const VIETNAMESE = { i18n: { locale: () => 'vi', subscribe: () => () => undefined } };

describe('the picture viewer, in the editor', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const pictures = () => Array.from(element.querySelectorAll<HTMLImageElement>('.zre-media--image img'));
  const button = (label: string) => element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const doc = () => element.querySelector<HTMLElement>('.ProseMirror');
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const shown = () => ({
    count: document.querySelector('.zdoc-viewer__count')?.textContent,
    src: document.querySelector<HTMLImageElement>('.zdoc-viewer__image')?.getAttribute('src'),
  });
  /** The viewer, once its module has loaded (a dynamic import, a few ticks away). */
  const opened = () =>
    vi.waitFor(() => {
      const found = dialog();
      if (!found) {
        throw new Error('no viewer yet');
      }
      return found;
    });
  const key = (target: Element, type: 'keydown' | 'keyup', name: string) => {
    const event = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  const close = () => key(dialog() as HTMLElement, 'keydown', 'Escape');
  /** Every picture the viewer shows, from the one it opened at on, as Next turns to each. */
  const walk = () => {
    const seen = [shown()];
    const next = document.querySelector<HTMLButtonElement>('.zdoc-viewer__button--next');
    while (next && next.getAttribute('aria-disabled') !== 'true') {
      next.click();
      seen.push(shown());
    }
    return seen;
  };

  async function mount(props: RichEditorProps = {}): Promise<void> {
    mounted = mountEditor(element, { defaultValue: DOCUMENT, ...props });
    await until(() => mounted?.handle != null && pictures().length === 5);
  }

  /** Selects the picture as a tap or a click does, and waits for its row in the dock. */
  async function select(picture: HTMLImageElement): Promise<void> {
    picture.click();
    await until(() => picture.closest('.zre-media')?.classList.contains('ProseMirror-selectednode') === true);
  }

  beforeAll(() => {
    // ProseMirror scrolls the selection into view; jsdom computes no layout.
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
    if (dialog()) {
      close();
    }
    mounted?.destroy();
    element.remove();
  });

  describe("the dock's View", () => {
    it("opens the selected picture, among all of the document's pictures in order", async () => {
      await mount();
      await select(pictures()[0] as HTMLImageElement);
      button('View picture')?.click();
      await opened();

      expect(walk()).toEqual([
        { count: 'Picture 1 of 4', src: address('mountain') },
        { count: 'Picture 2 of 4', src: address('lake') },
        { count: 'Picture 3 of 4', src: address('forest') },
        { count: 'Picture 4 of 4', src: address('night') },
      ]);
    });

    it("opens a carousel's slide at its place, from the slider's row", async () => {
      await mount();
      await select(pictures()[2] as HTMLImageElement);
      await until(() => button('Delete image slider') !== null);
      button('View picture')?.click();
      await opened();

      expect(shown()).toEqual({ count: 'Picture 3 of 4', src: address('forest') });
    });

    it('speaks the editor language', async () => {
      await mount({ host: VIETNAMESE });
      await select(pictures()[4] as HTMLImageElement);
      button('Xem ảnh')?.click();
      const viewer = await opened();

      expect(shown()).toEqual({ count: 'Ảnh 4 trên 4', src: address('night') });
      expect(viewer.querySelector('.zdoc-viewer__button--close')?.getAttribute('aria-label')).toBe('Đóng');
    });

    it('is not offered for a picture whose address may not be loaded', async () => {
      await mount();
      await select(pictures()[3] as HTMLImageElement);

      expect(button('Describe image')).not.toBeNull();
      expect(button('View picture')).toBeNull();
    });

    it('is not offered for a video', async () => {
      await mount();
      (element.querySelector('.zre-media video') as HTMLVideoElement).click();
      await until(() => button('Delete video') !== null);

      expect(button('View picture')).toBeNull();
    });

    it("is not offered in the slider's row for a slide of text", async () => {
      await mount();
      const slide = Array.from(element.querySelectorAll('div[data-type="carousel"] p')).find(
        (line) => line.textContent === 'Trang chữ',
      );
      // The caret in the slide, as a tap puts it: ProseMirror reads it on the selectionchange.
      doc()?.focus();
      getSelection()?.collapse(slide?.firstChild ?? null, 2);
      document.dispatchEvent(new Event('selectionchange'));
      await until(() => button('Image slider options') !== null);
      button('Image slider options')?.click();
      await until(() => button('Delete image slider') !== null);

      expect(button('View picture')).toBeNull();
    });

    it("closes on the browser's Back, as in the read view: it adds an entry to the history", async () => {
      await mount();
      const before: unknown = history.state;
      await select(pictures()[0] as HTMLImageElement);
      button('View picture')?.click();
      await opened();
      // Its entry, once the last viewer's own Back has landed.
      await vi.waitFor(() => expect(history.state).not.toEqual(before));

      history.back();

      await vi.waitFor(() => expect(dialog()).toBeNull());
      expect(document.activeElement).toBe(doc());
    });

    it('closes with the editor', async () => {
      await mount();
      await select(pictures()[0] as HTMLImageElement);
      button('View picture')?.click();
      await opened();

      mounted?.destroy();

      await vi.waitFor(() => expect(dialog()).toBeNull());
    });

    it('gives focus back to the editor as the viewer closes, the picture still selected', async () => {
      await mount();
      const forest = pictures()[2] as HTMLImageElement;
      await select(forest);
      button('View picture')?.click();
      await opened();
      expect(doc()?.contains(document.activeElement)).toBe(false);

      close();

      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(doc());
      expect(forest.closest('.zre-media')?.classList.contains('ProseMirror-selectednode')).toBe(true);
    });
  });

  describe('while the editor takes edits', () => {
    it('selects a picture on a click, and opens nothing', async () => {
      await mount();
      const [mountain] = pictures();
      await select(mountain as HTMLImageElement);
      await settled();

      expect(dialog()).toBeNull();
      expect(mountain?.hasAttribute('role')).toBe(false);
      expect(mountain?.hasAttribute('tabindex')).toBe(false);
    });
  });

  describe('while the editor takes no edits', () => {
    const press = (target: Element, from: [number, number], to: [number, number]) => {
      target.dispatchEvent(new PointerEvent('pointerdown', { clientX: from[0], clientY: from[1], bubbles: true }));
      target.dispatchEvent(new MouseEvent('click', { clientX: to[0], clientY: to[1], bubbles: true }));
    };

    it('makes each picture a button that opens a dialog, named by its description, or by its place without one', async () => {
      await mount({ readOnly: true });
      const [mountain, lake, forest, unsafe, night] = pictures();

      expect(
        [mountain, lake, forest, night].map((picture) => [
          picture?.tabIndex,
          picture?.getAttribute('role'),
          picture?.getAttribute('aria-haspopup'),
          picture?.getAttribute('aria-label'),
        ]),
      ).toEqual([
        [0, 'button', 'dialog', null],
        [0, 'button', 'dialog', null],
        [0, 'button', 'dialog', null],
        [0, 'button', 'dialog', 'Picture 4 of 4'],
      ]);
      // Shown without an address, it is no button.
      expect([unsafe?.hasAttribute('src'), unsafe?.hasAttribute('role')]).toEqual([false, false]);
    });

    it('opens a picture on a tap or a click, and gives focus back to it as the viewer closes', async () => {
      await mount({ readOnly: true });
      const lake = pictures()[1] as HTMLImageElement;
      lake.focus();
      press(lake, [10, 10], [12, 11]);
      await opened();

      expect(shown()).toEqual({ count: 'Picture 2 of 4', src: address('lake') });
      close();
      expect(document.activeElement).toBe(lake);
    });

    it('opens nothing at the end of a swipe: a pointer that moved, or a carousel that scrolled', async () => {
      await mount({ readOnly: true });
      const forest = pictures()[2] as HTMLImageElement;
      const strip = forest.closest('div[data-type="carousel"]') as HTMLElement;
      let scroll = 0;
      Object.defineProperty(strip, 'scrollLeft', { configurable: true, get: () => scroll });

      press(forest, [100, 10], [40, 12]);
      await settled();
      expect(dialog()).toBeNull();

      forest.dispatchEvent(new PointerEvent('pointerdown', { clientX: 10, clientY: 10, bubbles: true }));
      scroll = 240;
      forest.dispatchEvent(new MouseEvent('click', { clientX: 10, clientY: 10, bubbles: true }));
      await settled();
      expect(dialog()).toBeNull();

      press(forest, [10, 10], [10, 10]);
      await opened();
      expect(shown().count).toBe('Picture 3 of 4');
    });

    it('opens a focused picture with Enter, and with Space as it comes up', async () => {
      await mount({ readOnly: true });
      const [mountain, , , , night] = pictures();
      (mountain as HTMLImageElement).focus();
      expect(key(mountain as HTMLImageElement, 'keydown', 'Enter').defaultPrevented).toBe(true);
      await opened();
      expect(shown().count).toBe('Picture 1 of 4');
      close();

      // Space coming up on a picture it did not go down on opens nothing.
      (night as HTMLImageElement).focus();
      key(night as HTMLImageElement, 'keyup', ' ');
      await settled();
      expect(dialog()).toBeNull();

      expect(key(night as HTMLImageElement, 'keydown', ' ').defaultPrevented).toBe(true);
      await settled();
      expect(dialog()).toBeNull();
      key(night as HTMLImageElement, 'keyup', ' ');
      await opened();
      expect(shown().count).toBe('Picture 4 of 4');
    });

    it('lets a picture go once its address may no longer be loaded, and counts the others again', async () => {
      await mount({ readOnly: true });
      const [mountain, , , , night] = pictures();
      const content = (DOCUMENT.content ?? []).slice(1);

      mounted?.handle?.setContent({ ...DOCUMENT, content: [{ type: 'image', attrs: { src: UNSAFE } }, ...content] });
      await until(() => mountain?.hasAttribute('src') === false);

      // The same elements, drawn again with their new attributes.
      expect(pictures()[0]).toBe(mountain);
      expect([mountain?.hasAttribute('role'), mountain?.hasAttribute('tabindex')]).toEqual([false, false]);
      expect(night?.getAttribute('aria-label')).toBe('Picture 3 of 3');
    });

    it('names a picture in the editor language as it changes, and lets it go once the editor takes edits again', async () => {
      await mount({ readOnly: true });
      // Looked up each time: a new host draws the pictures anew.
      const night = () => pictures()[4] as HTMLImageElement;
      expect(night().getAttribute('aria-label')).toBe('Picture 4 of 4');

      mounted?.update({ host: VIETNAMESE });
      await until(() => night().getAttribute('aria-label') === 'Ảnh 4 trên 4');

      mounted?.update({ readOnly: false });
      await until(() => doc()?.getAttribute('contenteditable') === 'true');

      expect(['tabindex', 'role', 'aria-haspopup', 'aria-label'].filter((name) => night().hasAttribute(name))).toEqual(
        [],
      );
      await select(night());
      await settled();
      expect(dialog()).toBeNull();
    });
  });

  describe("the viewer's code", () => {
    const VIEWER = '@codertapsu/editor-render/image-viewer';

    /**
     * A fresh copy of the editor, whose memo of the viewer is empty, drawn
     * with `props`. Its viewer counts its loads, the first failing if asked,
     * and the viewers it opens.
     */
    async function fresh(props: RichEditorProps, firstFails = false): Promise<{ loads: number; opens: number }> {
      vi.resetModules();
      const counts = { loads: 0, opens: 0 };
      vi.doMock(VIEWER, async (importOriginal) => {
        counts.loads += 1;
        if (firstFails && counts.loads === 1) {
          throw new Error('offline');
        }
        const viewer = await importOriginal<typeof import('@codertapsu/editor-render/image-viewer')>();
        return {
          ...viewer,
          openImageViewer: (...args: Parameters<typeof viewer.openImageViewer>) => {
            counts.opens += 1;
            return viewer.openImageViewer(...args);
          },
        };
      });
      const { mountEditor: freshMount } = await import('./mount-editor.js');
      mounted = freshMount(element, { defaultValue: DOCUMENT, ...props });
      await until(() => mounted?.handle != null && pictures().length === 5);
      return counts;
    }

    afterEach(() => {
      vi.doUnmock(VIEWER);
    });

    it('is not loaded for pictures made buttons, only once one is pressed', async () => {
      const counts = await fresh({ readOnly: true });
      await settled();
      expect(pictures()[0]?.getAttribute('role')).toBe('button');
      expect(counts.loads).toBe(0);

      pictures()[0]?.click();
      await opened();
      expect(counts.loads).toBe(1);
    });

    it('loads on the first picture opened, never before, and once; a second press meanwhile opens no second viewer', async () => {
      const counts = await fresh({});
      await select(pictures()[0] as HTMLImageElement);
      await settled();
      expect(button('View picture')).not.toBeNull();
      expect(counts.loads).toBe(0);

      button('View picture')?.click();
      button('View picture')?.click();
      await opened();
      await settled();
      expect(counts).toEqual({ loads: 1, opens: 1 });
      close();
      button('View picture')?.click();
      await opened();
      expect(counts).toEqual({ loads: 1, opens: 2 });
    });

    it('is asked for again on the next press when it failed to load', async () => {
      const counts = await fresh({}, true);
      await select(pictures()[0] as HTMLImageElement);
      button('View picture')?.click();
      await vi.waitFor(() => expect(counts.loads).toBe(1));
      await settled();
      expect(dialog()).toBeNull();

      button('View picture')?.click();
      await opened();
      expect(counts.loads).toBe(2);
      expect(shown().count).toBe('Picture 1 of 4');
    });

    it('opens nothing when the editor goes while it loads', async () => {
      const counts = await fresh({});
      await select(pictures()[0] as HTMLImageElement);
      button('View picture')?.click();
      mounted?.destroy();
      await vi.waitFor(() => expect(counts.loads).toBe(1));
      await settled();

      // None at all, not even one the editor's end closes at once.
      expect(counts).toEqual({ loads: 1, opens: 0 });
      expect(dialog()).toBeNull();
    });
  });
});
