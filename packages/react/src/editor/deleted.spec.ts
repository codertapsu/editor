import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { NodeSelection, type Transaction } from '@tiptap/pm/state';

import { deleteBlock } from './blocks.js';
import type {} from './commands.js';
import { deleting, deletingIn, selectedDeleted, slideDeleted, undoOffer } from './deleted.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const picture = (name: string): JSONContent => ({
  type: 'image',
  attrs: { src: `https://cdn.example.com/${name}.png` },
});
const cell = (value: string): JSONContent => ({ type: 'tableCell', content: [p(value)] });
const DOC: JSONContent = {
  type: 'doc',
  content: [
    p('Trước'),
    {
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('a'), cell('b')] },
        { type: 'tableRow', content: [cell('c'), cell('d')] },
      ],
    },
    p('Sau'),
  ],
};

/** The position `offset` characters into the first textblock reading `value`. */
function at(editor: Editor, value: string, offset = 0): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent === value) {
      found = pos + 1 + offset;
    }

    return found < 0;
  });

  return found;
}

/** Each top-level block: a table as "table", a line as its text. */
const blocks = (editor: Editor) =>
  Array.from({ length: editor.state.doc.childCount }, (_, index) => editor.state.doc.child(index)).map((node) =>
    node.type.name === 'table' ? `table: ${node.textContent}` : node.textContent,
  );

/** What each transaction the editor applies from now on means for the offer to undo a delete. */
function offers(editor: Editor): ReturnType<typeof undoOffer>[] {
  const seen: ReturnType<typeof undoOffer>[] = [];
  editor.on('transaction', ({ transaction }: { transaction: Transaction }) => seen.push(undoOffer(transaction)));

  return seen;
}

/** The table deleted from its row, as the dock's Delete table does (runOnTable). */
const deleteTable = (editor: Editor) => deletingIn(editor.chain().focus().deleteTable(), 'table').run();

describe('a block deleted from its controls', () => {
  let editors: Editor[] = [];

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editors.forEach((editor) => editor.destroy());
    editors = [];
    document.body.replaceChildren();
  });

  const create = (content: JSONContent = DOC) => {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({}),
      content,
    });
    editors.push(editor);

    return editor;
  };

  it('marks the delete with what it took, for a command or a chain of Tiptap commands', () => {
    const editor = create();
    const seen = offers(editor);

    editor.commands.setTextSelection(at(editor, 'c'));
    expect(deleteTable(editor)).toBe(true);
    editor.commands.setTextSelection(at(editor, 'Sau'));
    expect(
      editor
        .chain()
        .command(({ state, dispatch }) => deleting('block', deleteBlock)(state, dispatch))
        .run(),
    ).toBe(true);

    expect(blocks(editor)).toEqual(['Trước']);
    // The selections set between them offer nothing.
    expect(seen.filter(Boolean)).toEqual(['table', 'block']);
  });

  it('offers nothing when the command does nothing, though the chain is still sent', () => {
    const editor = create();
    const seen = offers(editor);
    // Not in a table: no row to delete.
    editor.commands.setTextSelection(at(editor, 'Sau'));

    expect(deletingIn(editor.chain().focus().deleteRow(), 'row').run()).toBe(false);
    expect(blocks(editor)).toEqual(['Trước', 'table: abcd', 'Sau']);
    expect(seen.filter(Boolean)).toEqual([]);
  });

  it("ends the offer at one's own edit, undo or redo", () => {
    const editor = create();
    editor.commands.setTextSelection(at(editor, 'c'));
    deleteTable(editor);
    const seen = offers(editor);

    editor.commands.undo();
    editor.commands.redo();
    editor.commands.insertContentAt(at(editor, 'Sau', 3), '!');

    expect(seen.filter(Boolean)).toEqual(['ended', 'ended', 'ended']);
  });

  it('is undone alone: Undo takes back the delete, not the typing just before it', () => {
    const editor = create();
    // Typed into the table, then the table deleted at once: one change, as
    // the history would otherwise group them.
    editor.commands.insertContentAt(at(editor, 'c', 1), 'x');
    deleteTable(editor);
    expect(blocks(editor)).toEqual(['Trước', 'Sau']);

    editor.commands.undo();
    expect(blocks(editor)).toEqual(['Trước', 'table: abcxd', 'Sau']);
    editor.commands.undo();
    expect(blocks(editor)).toEqual(['Trước', 'table: abcd', 'Sau']);
  });

  it("names a slide's delete by what it takes: its picture, the slide, or the slider with the last one", () => {
    const editor = create({
      type: 'doc',
      content: [{ type: 'carousel', content: [picture('a'), p('Chữ')] }, p('Sau')],
    });

    editor.commands.setNodeSelection(1);
    expect(slideDeleted(editor.state)).toBe('picture');
    editor.commands.setTextSelection(at(editor, 'Chữ', 1));
    expect(slideDeleted(editor.state)).toBe('slide');

    editor.chain().setNodeSelection(1).deleteSelection().run();
    editor.commands.setTextSelection(at(editor, 'Chữ', 1));
    expect(editor.state.doc.firstChild?.childCount).toBe(1);
    expect(slideDeleted(editor.state)).toBe('carousel');
  });

  it('names a block selected whole by its type', () => {
    const editor = create({
      type: 'doc',
      content: [
        picture('a'),
        { type: 'video', attrs: { src: 'https://cdn.example.com/a.mp4' } },
        { type: 'file', attrs: { src: 'https://cdn.example.com/a.pdf', name: 'a.pdf' } },
        {
          type: 'embed',
          attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' },
        },
        { type: 'horizontalRule' },
        { type: 'callout', attrs: { variant: 'info' }, content: [p('Lưu ý')] },
        p('Sau'),
      ],
    });
    const named: string[] = [];
    editor.state.doc.forEach((node, offset) => {
      if (node.type.name !== 'paragraph') {
        const { state } = editor;
        named.push(selectedDeleted(state.apply(state.tr.setSelection(NodeSelection.create(state.doc, offset)))));
      }
    });
    editor.commands.setTextSelection(at(editor, 'Sau', 1));
    named.push(selectedDeleted(editor.state));

    expect(named).toEqual(['image', 'video', 'file', 'embed', 'divider', 'block', 'block']);
  });
});

describe('a block deleted from its controls, in a live note', () => {
  let editors: Editor[] = [];

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editors.forEach((editor) => editor.destroy());
    editors = [];
  });

  /** Two people on one note: two Y.Docs joined as the server joins its clients, each with an editor. */
  function twoPeople(): { a: Editor; b: Editor } {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const relay = {};
    for (const [from, to] of [
      [docA, docB],
      [docB, docA],
    ] as const) {
      from.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== relay) {
          Y.applyUpdate(to, update, relay);
        }
      });
    }
    seedYDoc(docA, DOC);
    const editorOn = (ydoc: Y.Doc) =>
      new Editor({
        element: document.createElement('div'),
        // As a live note's editors are built: Yjs owns undo.
        extensions: [
          ...createSchemaExtensions({ undoRedo: false }),
          Collaboration.configure({ document: ydoc, field: 'zdoc' }),
        ],
      });
    editors = [editorOn(docA), editorOn(docB)];
    const [a, b] = editors as [Editor, Editor];

    return { a, b };
  }

  it("is undone for both, and alone: a collaborator's edit meanwhile stays", () => {
    const { a, b } = twoPeople();
    a.commands.setTextSelection(at(a, 'c'));
    deleteTable(a);
    expect(blocks(b)).toEqual(['Trước', 'Sau']);

    b.commands.insertContentAt(at(b, 'Sau', 3), '!');
    expect(blocks(a)).toEqual(['Trước', 'Sau!']);

    expect(a.commands.undo()).toBe(true);
    expect(blocks(a)).toEqual(['Trước', 'table: abcd', 'Sau!']);
    expect(blocks(b)).toEqual(['Trước', 'table: abcd', 'Sau!']);
  });

  it("keeps the offer through a collaborator's edit, and ends it at one's own undo or edit", () => {
    const { a, b } = twoPeople();
    const seen = offers(a);
    a.commands.setTextSelection(at(a, 'c'));
    deleteTable(a);
    expect(seen.filter(Boolean)).toEqual(['table']);

    seen.length = 0;
    b.commands.insertContentAt(at(b, 'Sau', 3), '!');
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter(Boolean)).toEqual([]);

    // Yjs's undo comes back as a change of the shared document: it ends the offer all the same.
    seen.length = 0;
    a.commands.undo();
    expect(seen).toContain('ended');

    seen.length = 0;
    a.commands.insertContentAt(at(a, 'Trước', 0), '¶');
    expect(seen.filter(Boolean)).toEqual(['ended']);
  });

  it('is undone alone with Yjs too: not the typing just before it', () => {
    const { a, b } = twoPeople();
    // Within Yjs's capture time, which would make them one undo step.
    a.commands.insertContentAt(at(a, 'c', 1), 'x');
    deleteTable(a);

    a.commands.undo();
    expect(blocks(a)).toEqual(['Trước', 'table: abcxd', 'Sau']);
    expect(blocks(b)).toEqual(['Trước', 'table: abcxd', 'Sau']);
  });
});
