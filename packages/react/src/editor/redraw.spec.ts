import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, Extension } from '@tiptap/core';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { drawnLater } from './drawn-later.js';

const layer = drawnLater('zreTest');

describe('drawing over the text, without a change to it', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions(),
        Extension.create({ name: 'zreTest', addProseMirrorPlugins: () => [layer.plugin()] }),
      ],
      content: '<p>Một hai ba</p>',
    });
  });
  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
  });

  it('keeps a selection that has just moved, and that the browser has not told of yet', () => {
    editor.view.focus();
    editor.commands.setTextSelection(11);
    const words = editor.view.dom.querySelector('p')!.firstChild!;
    const selection = getSelection()!;
    // Two presses of Shift+←: the browser moves the selection at once, and its event comes a moment later.
    selection.setBaseAndExtent(words, 10, words, 8);
    expect(editor.state.selection.empty).toBe(true);

    layer.draw(editor.view, DecorationSet.create(editor.state.doc, [Decoration.inline(1, 4, { class: 'drawn' })]));

    expect(editor.view.dom.querySelector('.drawn')?.textContent).toBe('Một');
    expect(selection.toString()).toBe('ba');
    expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([11, 9]);
  });

  it('leaves a selection elsewhere on the page alone', () => {
    const other = document.body.appendChild(document.createElement('p'));
    other.textContent = 'Beside it';
    getSelection()!.selectAllChildren(other);

    layer.draw(editor.view, DecorationSet.create(editor.state.doc, [Decoration.inline(1, 4, { class: 'drawn' })]));

    expect(getSelection()!.toString()).toBe('Beside it');
    expect(editor.state.selection.empty).toBe(true);
  });
});
