import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';

import { KeepSelectedMedia } from './media-keep.js';
import { SelectMediaOnTap } from './media-select.js';
import { withMediaView } from './media-view.js';

const PICTURE = { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } };
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('KeepSelectedMedia', () => {
  let editor: Editor;

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({ extend: { image: (image) => withMediaView(image) } }),
        SelectMediaOnTap,
        KeepSelectedMedia,
      ],
      content: { type: 'doc', content: [p('Trước'), PICTURE, p('Sau')] },
    });
  });

  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
  });

  const blocks = () =>
    ((editor.getJSON() as JSONContent).content ?? []).map((block) =>
      block.type === 'image' ? '[picture]' : (block.content?.[0]?.text ?? ''),
    );
  const tapPicture = () =>
    editor.view.dom
      .querySelector('.zre-media img')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  /** A letter typed as ProseMirror reads it from the page. */
  const typeLetter = (text: string) => {
    const { from, to } = editor.state.selection;
    const handled = editor.view.someProp('handleTextInput', (handle) =>
      handle(editor.view, from, to, text, () => editor.state.tr.insertText(text, from, to)),
    );
    if (!handled) {
      editor.view.dispatch(editor.state.tr.insertText(text, from, to));
    }
  };

  it('keeps a tapped picture when a letter is typed: the letter goes on a line just after it', () => {
    tapPicture();
    typeLetter('c');

    expect(blocks()).toEqual(['Trước', '[picture]', 'c', 'Sau']);
  });

  it('moves the caret after a selected picture as a keyboard starts a word, keeping the picture', () => {
    tapPicture();
    editor.view.dom.dispatchEvent(new Event('compositionstart'));

    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(blocks()).toEqual(['Trước', '[picture]', '', 'Sau']);
  });

  it.each([
    ['a character', { key: 'c' }],
    ["a keyboard's word (an IME key)", { key: 'Unidentified', keyCode: 229 }],
  ])('moves the caret after a selected picture on the keydown of %s, before anything is typed', (_kind, init) => {
    tapPicture();
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(blocks()).toEqual(['Trước', '[picture]', '', 'Sau']);
  });

  it('leaves a shortcut alone: the picture stays selected', () => {
    tapPicture();
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true, cancelable: true }),
    );

    expect(editor.state.selection).not.toBeInstanceOf(TextSelection);
    expect(blocks()).toEqual(['Trước', '[picture]', 'Sau']);
  });

  it('writes nothing in a read-only editor, whatever arrives', () => {
    tapPicture();
    editor.setEditable(false);
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true }));
    editor.view.dom.dispatchEvent(new Event('compositionstart'));
    editor.view.someProp('handleTextInput', (handle) => handle(editor.view, 0, 0, 'c', () => editor.state.tr));

    expect(blocks()).toEqual(['Trước', '[picture]', 'Sau']);
  });

  it('keeps a carousel selected whole when a letter is typed: the letter goes on a line just after it', () => {
    editor.commands.setContent({
      type: 'doc',
      content: [p('Trước'), { type: 'carousel', content: [PICTURE, p('Chữ')] }, p('Sau')],
    });
    // "Trước" takes 7: the carousel starts there.
    editor.commands.setNodeSelection(7);
    typeLetter('c');

    expect(((editor.getJSON() as JSONContent).content ?? []).map((block) => block.type)).toEqual([
      'paragraph',
      'carousel',
      'paragraph',
      'paragraph',
    ]);
    expect(blocks()[2]).toBe('c');
  });

  it('keeps a selected embed when a letter is typed: the letter goes on a line just after it', () => {
    editor.commands.setContent({
      type: 'doc',
      content: [
        p('Trước'),
        {
          type: 'embed',
          attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' },
        },
        p('Sau'),
      ],
    });
    editor.commands.setNodeSelection(7);
    typeLetter('c');

    expect(((editor.getJSON() as JSONContent).content ?? []).map((block) => block.type)).toEqual([
      'paragraph',
      'embed',
      'paragraph',
      'paragraph',
    ]);
    expect(blocks()[2]).toBe('c');
  });

  it('keeps a selected divider when a letter is typed: the letter goes on a line just after it', () => {
    editor.commands.setContent({ type: 'doc', content: [p('Trước'), { type: 'horizontalRule' }, p('Sau')] });
    editor.commands.setNodeSelection(7);
    typeLetter('c');

    expect(((editor.getJSON() as JSONContent).content ?? []).map((block) => block.type)).toEqual([
      'paragraph',
      'horizontalRule',
      'paragraph',
      'paragraph',
    ]);
    expect(blocks()[2]).toBe('c');
  });

  it('still deletes a selected picture with Backspace', () => {
    tapPicture();
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));

    expect(blocks()).toEqual(['Trước', 'Sau']);
  });

  it('asks for no keyboard while media is selected, and for it again once text is', () => {
    tapPicture();
    expect(editor.view.dom.getAttribute('inputmode')).toBe('none');

    editor.commands.setTextSelection(3);
    expect(editor.view.dom.hasAttribute('inputmode')).toBe(false);
  });

  it('asks for no keyboard from a touch on the media, before the browser decides, and for it from a touch on text', () => {
    // As a finger makes one: ProseMirror reads where its one touch is.
    const touchStart = (): Event => {
      const event = new Event('touchstart', { bubbles: true });
      Object.defineProperty(event, 'touches', { value: [{ clientX: 0, clientY: 0 }] });
      return event;
    };
    editor.view.dom.querySelector('.zre-media img')?.dispatchEvent(touchStart());
    expect(editor.view.dom.getAttribute('inputmode')).toBe('none');

    editor.view.dom.querySelector('p')?.dispatchEvent(touchStart());
    expect(editor.view.dom.hasAttribute('inputmode')).toBe(false);
  });
});
