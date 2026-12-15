import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';

import { findAgain, trackChanges } from './track-changes.js';

describe('trackChanges', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hai' }] }] },
    });
  });

  afterEach(() => editor.destroy());

  it('moves a position by every change until stopped, and says when its place is gone', () => {
    const changes = trackChanges(editor);
    // After "Hai"; a paragraph goes in above.
    editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'Một' }] });
    expect(changes.moves.mapResult(4)).toMatchObject({ pos: 9, deleted: false });

    // The paragraph holding it goes.
    editor.commands.deleteRange({ from: 5, to: 10 });
    expect(changes.moves.mapResult(4).deleted).toBe(true);

    changes.stop();
    const mapped = changes.moves.maps.length;
    editor.commands.insertContentAt(0, 'x');
    expect(changes.moves.maps.length).toBe(mapped);
  });

  it('finds a block again: where it maps to, else the one that matches, never one of several', () => {
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'A' }] },
                { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } },
              ],
            },
          ],
        },
      ],
    });
    const isPicture = (node: { type: { name: string }; attrs: Record<string, unknown> }) =>
      node.type.name === 'image' && node.attrs['src'] === 'https://cdn.example.com/a.png';
    // The picture, inside the list item, after its paragraph.
    const picture = 5;
    expect(editor.state.doc.nodeAt(picture)?.type.name).toBe('image');

    const unchanged = trackChanges(editor);
    expect(findAgain(editor.state.doc, unchanged, picture, isPicture)).toBe(picture);
    unchanged.stop();

    // A collaborator types in the same list: y-tiptap replaces the whole list.
    const changes = trackChanges(editor);
    const list = editor.state.doc.child(0).toJSON();
    list.content[0].content[0].content[0].text = 'AB';
    editor.view.dispatch(
      editor.state.tr.replaceWith(0, editor.state.doc.child(0).nodeSize, editor.state.schema.nodeFromJSON(list)),
    );
    expect(changes.moves.mapResult(picture).deleted).toBe(true);
    expect(findAgain(editor.state.doc, changes, picture, isPicture)).toBe(picture + 1);

    // Two pictures with the address: it cannot be told which.
    editor.commands.insertContentAt(0, { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } });
    expect(findAgain(editor.state.doc, changes, picture, isPicture)).toBeNull();
    // None at all.
    expect(findAgain(editor.state.doc, changes, picture, () => false)).toBeNull();
    changes.stop();
  });
});
