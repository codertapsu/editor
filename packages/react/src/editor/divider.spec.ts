import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

import { dividerState, selectedDivider, setDividerAttrs } from './divider.js';

describe('dividers', () => {
  let editor: Editor;

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content: [...content, { type: 'paragraph' }] },
    });
  };
  const run = (attrs: Record<string, unknown>) =>
    editor.commands.command(({ state, dispatch }) => setDividerAttrs(attrs)(state, dispatch));

  afterEach(() => editor?.destroy());

  it('reads the selected divider as editor-core draws it, and nothing else', () => {
    create(
      { type: 'horizontalRule', attrs: { variant: 'dashed', color: 'blue' } },
      // Yoopta's names for the defaults: drawn as none.
      { type: 'horizontalRule', attrs: { variant: 'solid', color: 'not-a-token' } },
    );

    editor.commands.setNodeSelection(0);
    expect(selectedDivider(editor.state)?.pos).toBe(0);
    expect(dividerState(editor.state)).toEqual({ variant: 'dashed', color: 'blue' });
    editor.commands.setNodeSelection(1);
    expect(dividerState(editor.state)).toEqual({ variant: null, color: null });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(dividerState(editor.state)).toBeNull();
  });

  it('sets its line and color in one undo step, still selected; nothing without one selected', () => {
    create({ type: 'horizontalRule' });
    editor.commands.setNodeSelection(0);

    expect(run({ variant: 'gradient', color: 'red' })).toBe(true);
    expect(editor.state.doc.child(0).attrs).toMatchObject({ variant: 'gradient', color: 'red' });
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    editor.commands.undo();
    expect(editor.state.doc.child(0).attrs).toMatchObject({ variant: null, color: null });

    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(run({ variant: 'dotted' })).toBe(false);
  });
});
