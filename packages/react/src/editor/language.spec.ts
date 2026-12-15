import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { undoDepth } from '@tiptap/pm/history';

import { languageChanged, onLanguageChange } from './language.js';

describe('a language change in the editor', () => {
  const editors: Editor[] = [];
  let word = 'Write something';

  /** An editor whose placeholder says `word`, read as the editor's own say theirs. */
  const create = () => {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({}),
        Placeholder.configure({ includeChildren: true, placeholder: () => word }),
      ],
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Một' }] }, { type: 'paragraph' }],
      },
    });
    editors.push(editor);

    return editor;
  };
  const placeholder = (editor: Editor) =>
    editor.view.dom.querySelector('p[data-placeholder]')?.getAttribute('data-placeholder') ?? null;

  afterEach(() => {
    for (const editor of editors.splice(0)) {
      editor.destroy();
    }
    document.body.replaceChildren();
    word = 'Write something';
  });

  it("reaches its own editor's views only, until they stop listening", () => {
    const [first, second] = [create(), create()];
    const redraw = vi.fn();
    const stop = onLanguageChange(first.view, redraw);

    languageChanged(second.view);
    expect(redraw).not.toHaveBeenCalled();
    languageChanged(first.view);
    expect(redraw).toHaveBeenCalledTimes(1);

    stop();
    languageChanged(first.view);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it('draws the placeholders again at once, with no change, undo step or update', () => {
    const editor = create();
    // A typed change to undo, and the caret in the empty line after it.
    editor.chain().setTextSelection(4).insertContent(' hai').setTextSelection(9).run();
    expect(placeholder(editor)).toBe('Write something');
    const shown = editor.state.doc;
    const selection = editor.state.selection;
    const depth = undoDepth(editor.state);
    expect(depth).toBe(1);
    const updates = vi.fn();
    editor.on('update', updates);

    word = 'Viết gì đó';
    languageChanged(editor.view);

    expect(placeholder(editor)).toBe('Viết gì đó');
    expect(editor.state.doc).toBe(shown);
    expect(editor.state.selection.eq(selection)).toBe(true);
    expect(undoDepth(editor.state)).toBe(depth);
    expect(updates).not.toHaveBeenCalled();
  });

  it("leaves a composition alone: its views hear it, and the composition's own transactions draw the rest", () => {
    const editor = create();
    editor.commands.setTextSelection(6);
    const redraw = vi.fn();
    onLanguageChange(editor.view, redraw);
    const transactions = vi.fn();
    editor.on('transaction', transactions);
    Object.defineProperty(editor.view, 'composing', { configurable: true, get: () => true });

    word = 'Viết gì đó';
    languageChanged(editor.view);

    expect(redraw).toHaveBeenCalledTimes(1);
    expect(transactions).not.toHaveBeenCalled();
    expect(placeholder(editor)).toBe('Write something');
  });
});
