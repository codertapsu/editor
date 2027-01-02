import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { type Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { cellAround, CellSelection, TableMap } from '@tiptap/pm/tables';

import { TableRepairAfterSync } from './table-repair-after-sync.js';

import type {} from './commands.js';
import { mergeCell } from './table.js';
import { runOnTable, TableRepairFirst, withTableRepair } from './table-repair.js';
import { withTableView } from './table-view.js';

/**
 * Two people change one table's structure at once, on a live note: one adds
 * a column while the other, offline, adds a row. After they sync, the new row
 * is a cell short. Two editors on two Y.Docs, joined by a relay that can cut
 * the line, as the server joins clients.
 *
 * The repair that follows the sync is dropped (TableRepairAfterSync): the
 * table stays as the sync left it, the same for both, until one of them acts
 * on it, and whoever does repairs it first (runOnTable, TableRepairFirst).
 * So it is repaired once, and no structural edit ever works from the uneven
 * table: those that try are refused (withTableRepair).
 */

/** Two Y.Docs joined as the server would join them, with a switch to cut the line. */
class Relay {
  private online = true;
  private readonly waiting = new Map<Y.Doc, Uint8Array[]>();

  public constructor(
    private readonly a: Y.Doc,
    private readonly b: Y.Doc,
  ) {
    this.join(a, b);
    this.join(b, a);
  }

  public cut(): void {
    this.online = false;
  }

  /** Back online: each side gets what the other wrote meanwhile. */
  public restore(): void {
    this.online = true;
    for (const [to, updates] of this.waiting) {
      this.waiting.delete(to);
      updates.forEach((update) => Y.applyUpdate(to, update, this));
    }
  }

  private join(from: Y.Doc, to: Y.Doc): void {
    from.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) {
        return;
      }
      if (this.online) {
        Y.applyUpdate(to, update, this);
      } else {
        this.waiting.set(to, [...(this.waiting.get(to) ?? []), update]);
      }
    });
  }
}

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const cell = (text: string): JSONContent => ({ type: 'tableCell', content: [p(text)] });
const TABLE: JSONContent = {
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

function editorOn(ydoc: Y.Doc): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: [
      // As a live note's editors are built: Yjs owns undo.
      ...createSchemaExtensions({
        undoRedo: false,
        extend: { table: (table) => withTableRepair(withTableView(table)) },
      }),
      Collaboration.configure({ document: ydoc, field: 'zdoc' }),
      TableRepairAfterSync,
      TableRepairFirst,
    ],
    enableContentCheck: true,
  });
}

/** Puts the caret at the start of the text `text`. */
function caretAt(editor: Editor, text: string): void {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text === text) {
      at = pos;
    }
  });
  editor.commands.setTextSelection(at);
}

function tableWithPos(editor: Editor): { table: ProseMirrorNode; pos: number } {
  let found: { table: ProseMirrorNode; pos: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    found ??= node.type.name === 'table' ? { table: node, pos } : null;
    return found === null;
  });
  if (!found) {
    throw new Error('no table');
  }

  return found;
}

const tableOf = (editor: Editor) => tableWithPos(editor).table;

/** The position just before the cell at `row`, `column` (indexes among the row's cells). */
function cellPos(editor: Editor, row: number, column: number): number {
  const { table, pos } = tableWithPos(editor);
  let at = pos + 1;
  for (let index = 0; index < row; index += 1) {
    at += table.child(index).nodeSize;
  }
  at += 1;
  for (let index = 0; index < column; index += 1) {
    at += table.child(row).child(index).nodeSize;
  }

  return at;
}

/** Puts the caret in the cell at `row`, `column` (indexes among the row's cells). */
function caretInCell(editor: Editor, row: number, column: number): void {
  // Into the cell, then into its paragraph.
  editor.commands.setTextSelection(cellPos(editor, row, column) + 2);
}

/** A press of the mouse at the start of `text`, as prosemirror-tables starts a cell selection. */
function mousedownAt(editor: Editor, text: string): void {
  caretAt(editor, text);
  const pos = editor.state.selection.from;
  // jsdom lays nothing out: ProseMirror is told where the pointer is.
  editor.view.posAtCoords = () => ({ pos, inside: -1, affinity: 1 });
  editor.view.dom.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 1, clientY: 1 }),
  );
}

/** The row and column (indexes among the row's cells) of the caret's cell. */
function caretCell(editor: Editor): { row: number; column: number } {
  const $cell = cellAround(editor.state.selection.$head);
  if (!$cell) {
    throw new Error('not in a cell');
  }

  return { row: $cell.index($cell.depth - 1), column: $cell.index($cell.depth) };
}

/** A key pressed in the editor, through its keymaps and handlers. */
function press(editor: Editor, key: string): void {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event));
}

/** Every cell's text, empty cells left out, in order: what must survive. */
const texts = (editor: Editor) => {
  const found: string[] = [];
  tableOf(editor).descendants((node) => {
    if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
      if (node.textContent) {
        found.push(node.textContent);
      }
      return false;
    }
    return true;
  });

  return found;
};

/** Cells per row: what a rectangular table has the same of everywhere. */
const shape = (editor: Editor) => {
  const table = tableOf(editor);
  const rows: number[] = [];
  table.forEach((row) => rows.push(row.childCount));

  return { rows, problems: TableMap.get(table).problems ?? null };
};

describe('two people changing a table at once (live note)', () => {
  let editors: Editor[] = [];

  beforeAll(() => {
    // ProseMirror measures layout that jsdom does not compute.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editors.forEach((editor) => editor.destroy());
    editors = [];
  });

  /** Two editors on one seeded table, B having added a row offline while A added a column. */
  function crossed(): { a: Editor; b: Editor; docA: Y.Doc; docB: Y.Doc; relay: Relay } {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const relay = new Relay(docA, docB);
    seedYDoc(docA, TABLE);
    const a = editorOn(docA);
    const b = editorOn(docB);
    editors = [a, b];

    relay.cut();
    caretAt(b, 'c');
    b.chain().addRowAfter().run();
    caretAt(a, 'a');
    a.chain().addColumnAfter().run();
    expect(shape(a).rows).toEqual([3, 3]);
    expect(shape(b).rows).toEqual([2, 2, 2]);

    return { a, b, docA, docB, relay };
  }

  const converged = (docA: Y.Doc, docB: Y.Doc) =>
    expect(Array.from(Y.encodeStateVector(docA))).toEqual(Array.from(Y.encodeStateVector(docB)));

  it('leaves the uneven table as the sync left it while both type elsewhere', () => {
    const { a, b, docA, docB, relay } = crossed();

    // Back online, then both type before hearing each other (latency), twice.
    relay.restore();
    relay.cut();
    caretAt(a, 'Trước');
    a.chain().insertContent('A').run();
    caretAt(b, 'Sau');
    b.chain().insertContent('B').run();
    relay.restore();
    caretAt(a, 'Sau');
    a.chain().insertContent('a').run();
    caretAt(b, 'Trước');
    b.chain().insertContent('b').run();

    // Nobody touched the table: nobody repaired it, so nothing was published twice.
    expect(shape(a).rows).toEqual([3, 3, 2]);
    expect(shape(a).problems).not.toBeNull();
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('is repaired once, by an edit in it', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();

    caretAt(b, 'c');
    b.chain().insertContent('x').run();

    expect(shape(a)).toEqual({ rows: [3, 3, 3], problems: null });
    expect(texts(a)).toEqual(['a', 'b', 'xc', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('deletes a column from the repaired table: the cells of other columns stay', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();

    // Uneven, the new row's missing cell maps onto the table's first cell:
    // deleting this column would have taken 'a' with it.
    caretAt(a, 'b');
    runOnTable(a, (chain) => chain.deleteColumn());

    expect(shape(a)).toEqual({ rows: [2, 2, 2], problems: null });
    expect(texts(a)).toEqual(['a', 'c']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('refuses a table command on the uneven table, when nothing repaired it first', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();

    caretAt(a, 'b');
    expect(a.chain().deleteColumn().run()).toBe(false);

    expect(shape(a).rows).toEqual([3, 3, 2]);
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('adds a column to the repaired table', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();

    caretAt(a, 'd');
    runOnTable(a, (chain) => chain.addColumnAfter());

    expect(shape(a)).toEqual({ rows: [4, 4, 4], problems: null });
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('merges a cell of the new row with the cell the repair adds', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();

    // The new row's last cell: uneven, it has no neighbour to merge with.
    caretInCell(a, 2, 1);
    expect(runOnTable(a, (chain) => mergeCell(chain, 'right'))).toBe(true);

    expect(shape(a)).toEqual({ rows: [3, 3, 2], problems: null });
    expect(tableOf(a).child(2).child(1).attrs['colspan']).toBe(2);
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('moves through it with Tab, into the cell the repair adds', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();

    caretAt(a, 'd');
    press(a, 'Tab');
    expect(caretCell(a)).toEqual({ row: 2, column: 0 });
    press(a, 'Tab');
    press(a, 'Tab');
    expect(caretCell(a)).toEqual({ row: 2, column: 2 });
    // Past the last cell, Tab adds a row.
    press(a, 'Tab');
    expect(caretCell(a)).toEqual({ row: 3, column: 0 });

    expect(shape(a)).toEqual({ rows: [3, 3, 3, 3], problems: null });
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('loses nothing when both change it within one round trip', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();

    relay.cut();
    caretAt(a, 'a');
    runOnTable(a, (chain) => chain.addRowAfter());
    caretAt(b, 'd');
    runOnTable(b, (chain) => chain.addColumnAfter());
    relay.restore();

    // Both repaired the same row first, as each acted: the same for both,
    // nothing lost. A's new row never saw B's column, and B's row holds both
    // repairs, so it is uneven again until the next edit in it evens it out,
    // a column wider (the accepted extra column).
    expect(shape(a).rows).toEqual([4, 3, 4, 5]);
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);

    caretAt(a, 'c');
    a.chain().insertContent('x').run();
    expect(shape(a)).toEqual({ rows: [5, 5, 5, 5], problems: null });
    expect(texts(a)).toEqual(['a', 'b', 'xc', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('writes nothing from an editor that may not edit (a viewer)', () => {
    const { a, docA, relay } = crossed();
    relay.restore();
    a.setEditable(false);
    const before = Array.from(Y.encodeStateVector(docA));

    caretAt(a, 'c');
    press(a, 'ArrowDown');
    mousedownAt(a, 'd');
    runOnTable(a, (chain) => chain.addRowAfter());

    // Its Y.Doc holds nothing the server never took: no repair, no row.
    expect(shape(a).rows).toEqual([3, 3, 2]);
    expect(Array.from(Y.encodeStateVector(docA))).toEqual(before);
  });

  it("never repairs under ProseMirror's own Backspace, nor a Backspace in a cell's text", () => {
    const { a, relay } = crossed();
    relay.restore();
    caretAt(a, 'd');
    a.commands.setTextSelection(a.state.selection.from + 1);

    // After a composition ProseMirror offers a plain Event, its edit already
    // worked out at the current positions: a repair would move them.
    const synthetic = document.createEvent('Event');
    synthetic.initEvent('keydown', true, true);
    Object.assign(synthetic, { key: 'Backspace', code: 'Backspace', keyCode: 8 });
    a.view.someProp('handleKeyDown', (handle) => handle(a.view, synthetic as KeyboardEvent));
    expect(shape(a).rows).toEqual([3, 3, 2]);

    press(a, 'Backspace');
    expect(shape(a).rows).toEqual([3, 3, 2]);
  });

  it('repairs before Backspace clears a selection of cells, then clears just those', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();
    a.view.dispatch(a.state.tr.setSelection(CellSelection.create(a.state.doc, cellPos(a, 0, 0), cellPos(a, 0, 2))));

    press(a, 'Backspace');

    expect(shape(a)).toEqual({ rows: [3, 3, 3], problems: null });
    expect(texts(a)).toEqual(['c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it.each<[string, (editor: Editor) => void]>([
    ['an arrow key', (editor) => press(editor, 'ArrowDown')],
    ['a press of the mouse', (editor) => mousedownAt(editor, 'd')],
    [
      'a paste',
      (editor) =>
        editor.view.someProp('handlePaste', (handle) =>
          handle(editor.view, new Event('paste') as ClipboardEvent, Slice.empty, false),
        ),
    ],
  ])('repairs before %s in it', (_label, act) => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();
    caretAt(a, 'c');

    act(a);

    expect(shape(a)).toEqual({ rows: [3, 3, 3], problems: null });
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('undoes a repaired command whole, back to the uneven table', () => {
    const { a, b, docA, docB, relay } = crossed();
    relay.restore();
    caretAt(a, 'b');
    runOnTable(a, (chain) => chain.deleteColumn());
    expect(shape(a).rows).toEqual([2, 2, 2]);

    a.commands.undo();

    expect(shape(a).rows).toEqual([3, 3, 2]);
    expect(texts(a)).toEqual(['a', 'b', 'c', 'd']);
    expect(b.getJSON()).toEqual(a.getJSON());
    converged(docA, docB);
  });

  it('refuses a selection of cells in an uneven table, wherever the caret is', () => {
    const { a, relay } = crossed();
    relay.restore();
    caretAt(a, 'Trước');

    expect(a.commands.setCellSelection({ anchorCell: cellPos(a, 1, 0), headCell: cellPos(a, 2, 1) })).toBe(false);
    expect(a.state.selection).not.toBeInstanceOf(CellSelection);
  });

  it("repairs only the caret's own table before a dock command", () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [
        ...createSchemaExtensions({ extend: { table: (table) => withTableRepair(withTableView(table)) } }),
        TableRepairFirst,
      ],
      content: {
        type: 'doc',
        content: [
          {
            type: 'table',
            content: [
              { type: 'tableRow', content: [cell('x'), cell('y')] },
              { type: 'tableRow', content: [cell('z')] },
            ],
          },
          { type: 'table', content: [{ type: 'tableRow', content: [cell('even')] }] },
        ],
      },
    });
    editors.push(editor);
    const rows = (index: number) => {
      const out: number[] = [];
      editor.state.doc.child(index).forEach((row) => out.push(row.childCount));
      return out;
    };
    caretAt(editor, 'even');

    runOnTable(editor, (chain) => chain.addRowAfter());

    expect(rows(1)).toEqual([1, 1]);
    // The uneven one nobody acted on is left as it was, for whoever does.
    expect(rows(0)).toEqual([2, 1]);
  });
});
