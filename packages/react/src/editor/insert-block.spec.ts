import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

import { insertCallout } from './callout.js';
import { insertDetails } from './details.js';
import { insertDivider } from './divider.js';
import { blockInsertPoint, insertBlock } from './insert-block.js';
import { insertNewTable } from './table.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const picture = (name: string): JSONContent => ({
  type: 'image',
  attrs: { src: `https://cdn.example.com/${name}.png` },
});
const cell = (...content: JSONContent[]): JSONContent => ({ type: 'tableCell', content });
const table = (...cells: JSONContent[]): JSONContent => ({
  type: 'table',
  content: [{ type: 'tableRow', content: cells }],
});

// The old editor's "+" put a new block after the current one; a block from
// "+" or "/" never splits a line, and never replaces what is selected.
describe('a block inserted where the caret is', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  /** The fixtures end in a line of text, or Tiptap's TrailingNode would add an empty one. */
  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({}),
      content: { type: 'doc', content },
    });
  };
  /** The position `offset` characters into the first textblock reading `value`. */
  const at = (value: string, offset = 0): number => {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === value) {
        found = pos + 1 + offset;
      }
      return found < 0;
    });
    return found;
  };
  /** The document as nested types, with each textblock's text. */
  const outline = (node: JSONContent = editor.getJSON()): unknown =>
    node.type === 'text'
      ? node.text
      : node.content?.some((child) => child.type === 'text')
        ? `${node.type}: ${node.content.map((child) => child.text ?? '').join('')}`
        : node.content
          ? { [String(node.type)]: node.content.map((child) => outline(child)) }
          : node.type;
  const caret = () => {
    const { $from } = editor.state.selection;
    return `${$from.parent.type.name}: ${$from.parent.textContent}@${$from.parentOffset}`;
  };
  const insert = (block: JSONContent) =>
    insertBlock(editor.chain().focus(), block, (tr, pos) => tr.setSelection(NodeSelection.create(tr.doc, pos))).run();

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it.each([
    ['its start', 0],
    ['its middle', 3],
    ['its end', 5],
  ])('goes after a line with text, the caret at %s, the line whole', (_case, offset) => {
    create(p('Trước'), p('Sau'));
    editor.commands.setTextSelection(at('Trước', offset));
    insert(picture('a'));

    expect(outline()).toEqual({ doc: ['paragraph: Trước', 'image', 'paragraph: Sau'] });
    expect(editor.state.selection.from).toBe(7);
    // One undo step.
    editor.commands.undo();
    expect(outline()).toEqual({ doc: ['paragraph: Trước', 'paragraph: Sau'] });
  });

  it("takes an empty line's place", () => {
    create(p('Trước'), p(), p('Sau'));
    editor.commands.setTextSelection(at('', 0));
    insert(picture('a'));

    expect(outline()).toEqual({ doc: ['paragraph: Trước', 'image', 'paragraph: Sau'] });
  });

  it('takes the place of an empty slide, and goes after the carousel when it may not be a slide', () => {
    create({ type: 'carousel', content: [picture('a'), p()] }, p('Sau'));
    editor.commands.setTextSelection(at('', 0));
    insert({ type: 'heading', attrs: { level: 2 }, content: [text('Tiêu đề')] });

    expect(outline()).toEqual({ doc: [{ carousel: ['image'] }, 'heading: Tiêu đề', 'paragraph: Sau'] });
  });

  it.each(['video', 'file'])('a %s goes after the carousel too, and the empty slide it was asked from goes', (type) => {
    create({ type: 'carousel', content: [picture('a'), p()] }, p('Sau'));
    const slide = at('', 0);
    const node = editor.schema.nodes[type]!;
    // Where its card shows while it is sent.
    expect(blockInsertPoint(editor.state.doc, slide, node)).toBe(5);
    editor.commands.setTextSelection(slide);
    insert({ type, attrs: { src: `https://cdn.example.com/a.${type}`, name: 'a' } });

    expect(outline()).toEqual({ doc: [{ carousel: ['image'] }, type, 'paragraph: Sau'] });
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    editor.commands.undo();
    expect(outline()).toEqual({ doc: [{ carousel: ['image', 'paragraph'] }, 'paragraph: Sau'] });
  });

  it('the only slide of a carousel stays, empty', () => {
    create({ type: 'carousel', content: [p()] }, p('Sau'));
    editor.commands.setTextSelection(at('', 0));
    insert({ type: 'horizontalRule' });

    expect(outline()).toEqual({ doc: [{ carousel: ['paragraph'] }, 'horizontalRule', 'paragraph: Sau'] });
  });

  it("never takes an empty title's place: it goes after the collapsible section, which keeps its title", () => {
    create(
      {
        type: 'details',
        attrs: { open: true },
        content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [p('Nội dung')] }],
      },
      p('Sau'),
    );
    editor.commands.setTextSelection(at('', 0));
    insert(picture('a'));

    expect(outline()).toEqual({
      doc: [{ details: ['detailsSummary', { detailsContent: ['paragraph: Nội dung'] }] }, 'image', 'paragraph: Sau'],
    });
  });

  it('replaces nothing selected: text, or a picture selected whole', () => {
    create(p('Trước'), picture('a'), p('Sau'));
    editor.commands.setTextSelection({ from: at('Trước', 1), to: at('Trước', 4) });
    insert(picture('b'));
    expect(outline()).toEqual({ doc: ['paragraph: Trước', 'image', 'image', 'paragraph: Sau'] });
    expect(editor.state.doc.child(1).attrs['src']).toBe('https://cdn.example.com/b.png');

    // "Trước" and its picture take 0 to 8.
    editor.commands.setNodeSelection(8);
    expect(editor.state.doc.nodeAt(8)?.attrs['src']).toBe('https://cdn.example.com/a.png');
    insert(picture('c'));
    expect(
      Array.from({ length: editor.state.doc.childCount }, (_, index) => editor.state.doc.child(index).attrs['src']),
    ).toEqual([
      undefined,
      'https://cdn.example.com/b.png',
      'https://cdn.example.com/a.png',
      'https://cdn.example.com/c.png',
      undefined,
    ]);
  });

  it('stays in a list item, a cell or a callout, after the line, as deep as the block may go', () => {
    create(
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('Một')] }] },
      table(cell(p('Ô'))),
      { type: 'callout', attrs: { variant: 'info' }, content: [p('Lưu ý')] },
      p('Sau'),
    );
    for (const line of ['Một', 'Ô', 'Lưu ý']) {
      editor.commands.setTextSelection(at(line, 1));
      insert(picture(line));
    }

    expect(outline()).toEqual({
      doc: [
        { bulletList: [{ listItem: ['paragraph: Một', 'image'] }] },
        { table: [{ tableRow: [{ tableCell: ['paragraph: Ô', 'image'] }] }] },
        { callout: ['paragraph: Lưu ý', 'image'] },
        'paragraph: Sau',
      ],
    });
  });

  it('goes after a collapsible section from its title, which takes nothing before its content, and after code', () => {
    create(
      {
        type: 'details',
        attrs: { open: true },
        content: [
          { type: 'detailsSummary', content: [text('Tiêu đề')] },
          { type: 'detailsContent', content: [p('Nội dung')] },
        ],
      },
      { type: 'codeBlock', attrs: { language: null }, content: [text('let a = 1;')] },
      p('Sau'),
    );
    editor.commands.setTextSelection(at('Tiêu đề', 3));
    insert(picture('a'));
    editor.commands.setTextSelection(at('let a = 1;', 4));
    insert(picture('b'));

    expect(outline()).toEqual({
      doc: [
        { details: ['detailsSummary: Tiêu đề', { detailsContent: ['paragraph: Nội dung'] }] },
        'image',
        'codeBlock: let a = 1;',
        'image',
        'paragraph: Sau',
      ],
    });
  });

  it('never puts a table into a table: it goes after the outermost one, from an empty line in a cell too', () => {
    create(p('Trước'), table(cell(p()), cell(p('Ô'))), p('Sau'));
    editor.commands.setTextSelection(at('', 0));
    insertNewTable(editor.chain().focus(), { rows: 1, cols: 2, withHeaderRow: false }).run();

    expect(outline()).toEqual({
      doc: [
        'paragraph: Trước',
        { table: [{ tableRow: [{ tableCell: ['paragraph'] }, { tableCell: ['paragraph: Ô'] }] }] },
        { table: [{ tableRow: [{ tableCell: ['paragraph'] }, { tableCell: ['paragraph'] }] }] },
        'paragraph: Sau',
      ],
    });
    // The caret in the new table's first cell.
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(editor.state.selection.$from.node(-2).type.name).toBe('tableRow');
    expect(editor.state.selection.from).toBeGreaterThan(at('Ô'));
  });

  describe('from the "+" sheet', () => {
    it('a table, a header row first if asked, the caret in its first cell', () => {
      create(p('Trước'), p('Sau'));
      editor.commands.setTextSelection(at('Trước', 2));
      insertNewTable(editor.chain().focus(), { rows: 2, cols: 2, withHeaderRow: true }).run();

      expect(outline()).toEqual({
        doc: [
          'paragraph: Trước',
          {
            table: [
              { tableRow: [{ tableHeader: ['paragraph'] }, { tableHeader: ['paragraph'] }] },
              { tableRow: [{ tableCell: ['paragraph'] }, { tableCell: ['paragraph'] }] },
            ],
          },
          'paragraph: Sau',
        ],
      });
      expect(caret()).toBe('paragraph: @0');
      expect(editor.state.selection.$from.node(-1).type.name).toBe('tableHeader');
    });

    it('a callout, the caret in its line', () => {
      create(p('Trước'), p('Sau'));
      editor.commands.setTextSelection(at('Trước', 2));
      insertCallout(editor.chain().focus()).run();

      expect(outline()).toEqual({ doc: ['paragraph: Trước', { callout: ['paragraph'] }, 'paragraph: Sau'] });
      expect(editor.state.selection.$from.node(-1).type.name).toBe('callout');
    });

    it('a collapsible section, open, the line kept out of it, the caret in its title', () => {
      create(p('Trước'), p('Sau'));
      editor.commands.setTextSelection(at('Trước', 2));
      insertDetails(editor.chain().focus()).run();

      expect(outline()).toEqual({
        doc: ['paragraph: Trước', { details: ['detailsSummary', { detailsContent: ['paragraph'] }] }, 'paragraph: Sau'],
      });
      expect(editor.state.doc.child(1).attrs['open']).toBe(true);
      expect(caret()).toBe('detailsSummary: @0');
    });

    it('a divider, the caret on a line of its own after it', () => {
      create(p('Trước'), p('Sau'));
      editor.commands.setTextSelection(at('Trước', 2));
      insertDivider(editor.chain().focus()).run();

      expect(outline()).toEqual({ doc: ['paragraph: Trước', 'horizontalRule', 'paragraph', 'paragraph: Sau'] });
      expect(caret()).toBe('paragraph: @0');
      // One undo step, the line kept.
      editor.commands.undo();
      expect(outline()).toEqual({ doc: ['paragraph: Trước', 'paragraph: Sau'] });
    });
  });
});
