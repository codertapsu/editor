import type { Editor, JSONContent } from '@tiptap/core';

import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** How often the sheet's chunk was asked for, and the loads that fail next. */
const chunk = vi.hoisted(() => ({ asked: 0, failures: 0 }));

/** The sheet, which paints and so needs a browser (apps/e2e), as what the editor sees of it: a picture, Save and Close. */
vi.mock('./mobile/picture-sheet.js', async () => {
  chunk.asked += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('offline');
  }
  const { createElement } = await import('react');

  return {
    PICTURE_EDIT_VI: {},
    PictureSheet: ({ src, onSave, onClose }: { src: string; onSave: (file: File) => void; onClose: () => void }) =>
      createElement(
        'div',
        { role: 'dialog', 'data-src': src },
        createElement(
          'button',
          { id: 'save', onClick: () => onSave(new File(['new'], 'picture.png', { type: 'image/png' })) },
          'Save',
        ),
        createElement('button', { id: 'close', onClick: onClose }, 'Close'),
      ),
  };
});

async function until(check: () => boolean): Promise<void> {
  for (let waited = 0; !check(); waited += 10) {
    if (waited > 3000) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const address = (name: string) => `https://cdn.example.com/${name}.png`;
const image = (name: string, alt: string): JSONContent => ({
  type: 'image',
  attrs: { src: address(name), alt, title: `Tên ${alt}`, height: 120 },
});
const DOCUMENT: JSONContent = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Một đoạn văn.' }] },
    image('mountain', 'Núi'),
    { type: 'carousel', attrs: { aspect: '4:3' }, content: [image('lake', 'Hồ'), image('forest', 'Rừng')] },
    { type: 'video', attrs: { src: 'https://cdn.example.com/clip.mp4' } },
  ],
};

describe('a picture cropped and drawn on, in the editor', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  /** What went to the host, each file by its name and its words. */
  let sent: [string, string][];

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const button = (label: string) => element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const press = (id: string) => sheet()!.querySelector<HTMLButtonElement>(`#${id}`)!.click();
  /** The document's pictures: each by its address, its description, its title and its height. */
  const pictures = () => {
    const found: unknown[][] = [];
    editorOf().state.doc.descendants(({ type, attrs }) => {
      if (type.name === 'image') {
        found.push([attrs['src'], attrs['alt'], attrs['title'], attrs['height']]);
      }
    });
    return found;
  };
  const mount = async (props: RichEditorProps = {}, host: Partial<EditorHost> = {}) => {
    mounted = mountEditor(element, {
      defaultValue: DOCUMENT,
      host: {
        imagePolicy: false,
        upload: async (file: File) => {
          sent.push([file.name, await file.text()]);
          return address('edited');
        },
        ...host,
      },
      ...props,
    });
    await until(() => mounted?.handle != null && element.querySelectorAll('.zre-media img').length === 3);
  };
  /** Selects a picture as a tap or a click does, and waits for its row in the dock. */
  const select = async (nth: number) => {
    const picture = element.querySelectorAll<HTMLImageElement>('.zre-media img')[nth]!;
    picture.click();
    await until(() => picture.closest('.zre-media')?.classList.contains('ProseMirror-selectednode') === true);
    await until(() => button('View picture') !== null);
  };
  const open = async (nth = 0) => {
    await select(nth);
    button('Crop and draw')!.click();
    await until(() => sheet() !== null);
  };

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });
  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    sent = [];
  });
  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  it('is asked for on the first press, says when it cannot be had, and is asked for again on the next', async () => {
    chunk.failures = 1;
    await mount();
    await select(0);
    expect(chunk.asked).toBe(0);
    button('Crop and draw')!.click();
    await until(() => notice() === "Couldn't open the picture editor. Check your connection and try again.");
    expect(sheet()).toBeNull();
    expect(pictures()[0]?.[0]).toBe(address('mountain'));

    button('Crop and draw')!.click();
    await until(() => sheet() !== null);
    expect(chunk.asked).toBe(2);
    expect(sheet()!.dataset['src']).toBe(address('mountain'));
  });

  it('goes in the place of the one it was, with its description, as one step', async () => {
    await mount();
    await open();
    press('save');
    await until(() => pictures()[0]?.[0] === address('edited'));

    expect(sent).toEqual([['picture.png', 'new']]);
    // As tall as its own shape asks: the stored height was the old one's.
    expect(pictures()).toEqual([
      [address('edited'), 'Núi', 'Tên Núi', null],
      [address('lake'), 'Hồ', 'Tên Hồ', 120],
      [address('forest'), 'Rừng', 'Tên Rừng', 120],
    ]);
    expect(sheet()).toBeNull();
    editorOf().commands.undo();
    expect(pictures()[0]).toEqual([address('mountain'), 'Núi', 'Tên Núi', 120]);
  });

  it('is found again after what others wrote meanwhile, a slide too', async () => {
    await mount();
    await open(1);
    expect(sheet()!.dataset['src']).toBe(address('lake'));
    editorOf().commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'Mới' }] });
    press('save');
    await until(() => pictures()[1]?.[0] === address('edited'));

    expect(pictures().map(([src]) => src)).toEqual([address('mountain'), address('edited'), address('forest')]);
  });

  it('changes nothing, and says so, where the picture is gone meanwhile', async () => {
    await mount();
    await open();
    const { state } = editorOf();
    let at = 0;
    state.doc.descendants(({ type, attrs }, pos) => {
      at = type.name === 'image' && attrs['alt'] === 'Núi' ? pos : at;
    });
    editorOf().view.dispatch(state.tr.delete(at, at + 1));
    press('save');
    await until(() => notice() === "The picture isn't here any more, so nothing was changed.");

    expect(sent).toEqual([]);
    expect(sheet()).toBeNull();
    expect(pictures()).toHaveLength(2);
  });

  it('leaves the picture selected as the sheet closes, and closes with the right to edit', async () => {
    await mount();
    await open();
    // The focus is the sheet's while it is open.
    sheet()!.querySelector<HTMLElement>('#close')!.focus();
    press('close');
    await until(() => sheet() === null);
    // Tiptap gives the focus a frame later.
    await until(() => document.activeElement === element.querySelector('.ProseMirror'));
    expect(button('Crop and draw')).not.toBeNull();
    expect(pictures()[0]?.[0]).toBe(address('mountain'));

    await open();
    mounted!.update({ readOnly: true });
    await until(() => sheet() === null);
    expect(pictures()[0]?.[0]).toBe(address('mountain'));
  });

  it('is offered for a picture alone, and only where one can be sent', async () => {
    await mount();
    element.querySelector<HTMLVideoElement>('.zre-media video')!.click();
    await until(() => button('Delete video') !== null);
    expect(button('Crop and draw')).toBeNull();
    mounted?.destroy();

    await mount({}, { upload: undefined });
    await select(0);
    expect(button('Crop and draw')).toBeNull();
  });
});
