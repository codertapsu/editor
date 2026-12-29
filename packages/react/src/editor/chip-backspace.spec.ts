import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import { KEY_TAKES } from './chip-backspace.js';
import { withChipView } from './chip-view.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const lan: JSONContent = { type: 'mention', attrs: { kind: 'user', id: 'lan', label: 'Lan' } };

describe('Backspace right after a chip', () => {
  let editor: Editor;

  const open = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({
        extend: {
          mention: (mention) =>
            withChipView(mention, {
              provider: () => undefined,
              locale: () => 'vi',
              words: () => ({ noAccess: '', done: '', closed: '', overdue: '' }),
              pressed: () => undefined,
              open: () => undefined,
              canOpen: () => false,
            }),
        },
      }),
      content: { type: 'doc', content },
    });
  };
  const on = (platform: string) => vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  /** Presses the key with the caret at `at`, and says whether the browser was left to do its own with it. */
  const press = (at: number, init: KeyboardEventInit = {}) => {
    editor.commands.setTextSelection(at);
    const event = new KeyboardEvent('keydown', {
      key: 'Backspace',
      keyCode: 8,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    editor.view.dom.dispatchEvent(event);

    return !event.defaultPrevented;
  };
  /** What iOS does a while later: deletes the letter before the caret. */
  const keyDeletes = () =>
    editor.view.dispatch(editor.state.tr.delete(editor.state.selection.from - 1, editor.state.selection.from));
  const lines = () => editor.getText({ blockSeparator: '|' });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('on an iPhone leaves one letter for the key to delete by itself, and nothing after it', () => {
    on('iPhone');
    open(p(text('Trên')), p(lan), p(text('Dưới')));
    // The line above, the chip's own, and the caret after it.
    const after = 1 + 4 + 1 + 1 + 1;

    expect(press(after)).toBe(true);
    expect(lines()).toBe('Trên|.|Dưới');
    keyDeletes();
    expect(lines()).toBe('Trên||Dưới');
    // The empty line is still there, the caret in it, for what is written next.
    editor.commands.insertContent('x');
    vi.advanceTimersByTime(KEY_TAKES * 2);
    expect(lines()).toBe('Trên|x|Dưới');
  });

  it('is one step to Undo, which brings the chip back', () => {
    on('iPhone');
    open(p(text('Hỏi '), lan, text(' nhé')));
    press(6);
    keyDeletes();
    expect(lines()).toBe('Hỏi  nhé');
    editor.commands.undo();

    expect(lines()).toBe('Hỏi @Lan nhé');
  });

  it('leaves no letter where the key deleted nothing, wherever the text went meanwhile', () => {
    on('iPad');
    open(p(text('Hỏi '), lan));
    press(6);
    // Somebody else writes further up.
    editor.view.dispatch(editor.state.tr.insertText('… ', 1));
    expect(lines()).toBe('… Hỏi .');
    vi.advanceTimersByTime(KEY_TAKES);
    expect(lines()).toBe('… Hỏi ');

    // And never a letter that is the writer's own.
    editor.commands.insertContent('Xong.');
    vi.advanceTimersByTime(KEY_TAKES * 2);
    expect(lines()).toBe('… Hỏi Xong.');
  });

  it('is as ever elsewhere: with another key, a word or a line at a time, beside no chip, and on a computer', () => {
    on('iPhone');
    open(p(text('Hỏi '), lan, text(' nhé')));
    press(6, { key: 'x', keyCode: 88 });
    press(6, { altKey: true });
    press(6, { metaKey: true });
    press(6, { isComposing: true });
    press(8);
    expect(lines()).not.toContain('.');
    editor.destroy();

    on('MacIntel');
    open(p(text('Hỏi '), lan, text(' nhé')));
    // ProseMirror's own: the chip is gone, and the browser kept from the key.
    expect(press(6)).toBe(false);
    expect(lines()).toBe('Hỏi  nhé');
  });

  it('does nothing more once the editor is gone', () => {
    on('iPhone');
    open(p(lan));
    press(2);
    const { view } = editor;
    const dispatched = vi.spyOn(view, 'dispatch');
    editor.destroy();
    vi.advanceTimersByTime(KEY_TAKES * 2);

    expect(dispatched).not.toHaveBeenCalled();
  });
});
