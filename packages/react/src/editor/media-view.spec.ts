import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

import { languageChanged } from './language.js';
import { withMediaView } from './media-view.js';

/** A pointer event as a mouse sends it (jsdom has no PointerEvent). */
const pointer = (type: string, clientX: number) =>
  Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX }), { pointerId: 1 });

describe('MediaView', () => {
  let editor: Editor;

  /** With `button`, the labels the editor gives media for its "⋯ Video" button. */
  const create = (node: JSONContent, button?: () => { text: string; label: string }, storage?: Storage) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({
        extend: {
          image: (image) => withMediaView(image, button),
          video: (video) => withMediaView(video, button, storage),
        },
      }),
      content: { type: 'doc', content: [node, { type: 'paragraph' }] },
    });
  };
  const frame = () => editor.view.dom.querySelector('.zre-media__frame') as HTMLElement;
  const handle = () => editor.view.dom.querySelector('.zre-media__handle') as HTMLElement;
  const attrs = () => editor.state.doc.child(0).attrs;
  const labels = () => ({ text: 'Video', label: 'Video options' });
  const more = () => editor.view.dom.querySelector<HTMLButtonElement>('.zre-media__more');

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('draws a picture with its attributes, and a handle hidden from assistive tech', () => {
    create({
      type: 'image',
      attrs: { src: 'https://cdn.example.com/a.png', alt: 'Một chú mèo', width: 320, height: 240 },
    });
    const img = frame().querySelector('img') as HTMLImageElement;

    expect(img.getAttribute('src')).toBe('https://cdn.example.com/a.png');
    expect(img.getAttribute('alt')).toBe('Một chú mèo');
    expect(img.getAttribute('width')).toBe('320');
    expect(img.getAttribute('height')).toBe('240');
    expect(img.draggable).toBe(false);
    expect(handle().getAttribute('aria-hidden')).toBe('true');
    expect(handle().tabIndex).toBe(-1);
  });

  it('draws a video with its controls, and never autoplays it, even when stored', () => {
    create({ type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4', autoplay: true, loop: true } });
    const video = frame().querySelector('video') as HTMLVideoElement;

    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(video.getAttribute('playsinline')).toBe('true');
  });

  describe('where a video was stopped', () => {
    const FILM = { type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4' } };

    beforeEach(() => window.localStorage.clear());

    /** The video as the browser has it once it is loaded: ten minutes long. */
    const load = (): HTMLVideoElement => {
      const video = Object.defineProperties(frame().querySelector('video') as HTMLVideoElement, {
        readyState: { value: 1 },
        duration: { value: 600 },
        currentTime: { value: 0, writable: true },
      });
      video.dispatchEvent(new Event('loadedmetadata'));

      return video;
    };
    const stopAt = (video: HTMLVideoElement, time: number) => {
      video.currentTime = time;
      video.dispatchEvent(new Event('pause'));
    };

    it('is where it goes on as the note is opened again, resized meanwhile or not', () => {
      create(FILM, labels, window.localStorage);
      const video = load();
      expect(video.currentTime).toBe(0);
      editor.commands.setNodeSelection(0);
      editor.commands.updateAttributes('video', { width: 300 });
      expect(frame().querySelector('video')).toBe(video);
      stopAt(video, 100);
      editor.destroy();
      // Its view is gone: what it does now is nobody's.
      stopAt(video, 200);

      create(FILM, labels, window.localStorage);
      expect(load().currentTime).toBe(100);
      editor.destroy();
      create(FILM, labels);
      expect(load().currentTime).toBe(0);
    });

    it.each([{ autoplay: true }, { loop: true }, { controls: false }])(
      'is not kept for one that is not followed from its beginning to its end: %o',
      (attrs) => {
        create(FILM, labels, window.localStorage);
        const video = load();
        editor.commands.setNodeSelection(0);
        editor.commands.updateAttributes('video', attrs);
        stopAt(video, 100);
        expect(window.localStorage).toHaveLength(0);

        // Followed again, it has one.
        editor.commands.updateAttributes('video', { autoplay: null, loop: null, controls: null });
        stopAt(video, 110);
        expect(window.localStorage).toHaveLength(1);
      },
    );
  });

  it("draws schema 2's place, a picture's corners and a video's fit, as editor-core reads them", () => {
    create({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', align: 'center', radius: 12 } });
    const dom = () => editor.view.dom.querySelector('.zre-media') as HTMLElement;
    expect(dom().classList).toContain('zre-media--center');
    expect(dom().style.getPropertyValue('--zre-media-radius')).toBe('12px');

    editor.commands.setNodeSelection(0);
    editor.commands.updateAttributes('image', { align: 'right', radius: 99 });
    expect(dom().classList).toContain('zre-media--right');
    expect(dom().classList).not.toContain('zre-media--center');
    // Capped at 50, as editor-core draws it.
    expect(dom().style.getPropertyValue('--zre-media-radius')).toBe('50px');
    editor.commands.updateAttributes('image', { align: null, radius: null });
    expect(dom().className).toBe('zre-media zre-media--image ProseMirror-selectednode');
    expect(dom().style.getPropertyValue('--zre-media-radius')).toBe('');
    editor.destroy();

    // A video's corners are square: radius is a picture's. Its fit is drawn.
    create({ type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4', radius: 12, fit: 'cover' } });
    expect(dom().style.getPropertyValue('--zre-media-radius')).toBe('');
    expect((frame().querySelector('video') as HTMLVideoElement).style.objectFit).toBe('cover');
  });

  it.each([
    ['centred, both edges move: twice the pointer', 'center', 420],
    ['aligned right, the left edge moves: against the pointer', 'right', 240],
  ])('resizes media %s', (_case, align, width) => {
    create({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', width: 300, height: 150, align } });
    vi.spyOn(frame().querySelector('img') as HTMLElement, 'getBoundingClientRect').mockReturnValue({
      width: 300,
    } as DOMRect);

    handle().dispatchEvent(pointer('pointerdown', 100));
    handle().dispatchEvent(pointer('pointermove', 160));
    handle().dispatchEvent(pointer('pointerup', 160));
    expect(attrs()).toMatchObject({ width });
  });

  it('resizes with the handle as one transaction when the drag ends: one undo step, the ratio kept', () => {
    create({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', width: 300, height: 150 } });
    vi.spyOn(frame().querySelector('img') as HTMLElement, 'getBoundingClientRect').mockReturnValue({
      width: 300,
    } as DOMRect);
    const transactions = vi.fn();
    editor.on('transaction', transactions);

    handle().dispatchEvent(pointer('pointerdown', 100));
    for (const x of [120, 140, 160]) {
      handle().dispatchEvent(pointer('pointermove', x));
    }
    // The drag only moves the element's width: nothing written yet.
    expect(transactions).not.toHaveBeenCalled();
    expect((frame().querySelector('img') as HTMLElement).style.width).toBe('360px');

    handle().dispatchEvent(pointer('pointerup', 160));
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(attrs()).toMatchObject({ width: 360, height: 180 });
    expect((frame().querySelector('img') as HTMLElement).style.width).toBe('');

    editor.commands.undo();
    expect(attrs()).toMatchObject({ width: 300, height: 150 });
  });

  it('writes nothing for a press without a drag, and keeps a hundred pixels at least', () => {
    create({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', width: 300, height: 150 } });
    vi.spyOn(frame().querySelector('img') as HTMLElement, 'getBoundingClientRect').mockReturnValue({
      width: 300,
    } as DOMRect);
    const transactions = vi.fn();
    editor.on('transaction', transactions);

    handle().dispatchEvent(pointer('pointerdown', 100));
    handle().dispatchEvent(pointer('pointerup', 100));
    expect(transactions).not.toHaveBeenCalled();

    handle().dispatchEvent(pointer('pointerdown', 100));
    handle().dispatchEvent(pointer('pointermove', -500));
    handle().dispatchEvent(pointer('pointerup', -500));
    expect(attrs()).toMatchObject({ width: 100, height: 50 });
  });

  it('gives a video, and only a video, the button a finger selects it with: "⋯ Video", named for its options', () => {
    create({ type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4' } }, labels);

    expect(more()?.getAttribute('aria-label')).toBe('Video options');
    expect(more()?.textContent).toBe('Video');
    expect(more()?.querySelector('svg.zre-icon')?.getAttribute('data-icon')).toBe('more_horiz');
    expect(Array.from(more()?.children ?? [], (child) => child.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(more()?.type).toBe('button');
    expect(more()?.tabIndex).toBe(-1);
    editor.destroy();

    create({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } }, labels);
    expect(more()).toBeNull();
    editor.destroy();

    create({ type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4' } });
    expect(more()).toBeNull();
  });

  it("says the button's words again in a new language, as it is, and no longer once the view is gone", () => {
    let words = labels();
    const read = vi.fn(() => words);
    create({ type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4' } }, read);
    const button = more();
    expect(read).toHaveBeenCalledTimes(1);

    words = { text: 'Vi-đê-ô', label: 'Tuỳ chọn video' };
    languageChanged(editor.view);
    expect(more()).toBe(button);
    expect(button?.getAttribute('aria-label')).toBe('Tuỳ chọn video');
    expect(button?.textContent).toBe('Vi-đê-ô');

    // The video goes: its view stops listening.
    editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] });
    languageChanged(editor.view);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("selects the video with the button's click, a press on it keeping the focus where it is", () => {
    create({ type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4' } }, labels);
    // The caret in the line after the video.
    editor.commands.setTextSelection(2);
    editor.view.focus();
    const press = (type: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });
      more()?.dispatchEvent(event);

      return event.defaultPrevented;
    };
    expect([press('pointerdown'), press('mousedown')]).toEqual([true, true]);

    more()?.click();
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(0);
    expect(document.activeElement).toBe(editor.view.dom);

    // Already selected: no selection to set again.
    const selections = vi.fn();
    editor.on('transaction', ({ transaction }) => transaction.selectionSet && selections());
    more()?.click();
    expect(selections).not.toHaveBeenCalled();
  });

  it("selects nothing with the button's click in a read-only editor", () => {
    create({ type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4' } }, labels);
    editor.commands.setTextSelection(2);
    editor.setEditable(false);

    more()?.click();
    expect(editor.state.selection).not.toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(2);
  });

  it('resizes nothing in a read-only editor', () => {
    create({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', width: 300, height: 150 } });
    editor.setEditable(false);

    handle().dispatchEvent(pointer('pointerdown', 100));
    handle().dispatchEvent(pointer('pointermove', 200));
    handle().dispatchEvent(pointer('pointerup', 200));
    expect(attrs()).toMatchObject({ width: 300, height: 150 });
  });
});
