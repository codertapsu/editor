import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';

import type {} from './commands.js';
import {
  addLastColumn,
  addLastRow,
  COLUMN_WIDTHS,
  mergeCell,
  mergeCellRange,
  setCellAttrs,
  setColumnWidth,
  setTableAttrs,
  splitCell,
  tableState,
  tableStateAt,
} from './table.js';

const p = (text: string): JSONContent => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
const td = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'tableCell',
  attrs,
  content: [p(text)],
});
const th = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'tableHeader',
  attrs,
  content: [p(text)],
});
const tr = (...cells: JSONContent[]): JSONContent => ({ type: 'tableRow', content: cells });
const table = (...rows: JSONContent[]): JSONContent => ({ type: 'table', content: rows });

/** A header row (A B C) over two rows (d e f, g h i). */
const GRID = table(tr(th('A'), th('B'), th('C')), tr(td('d'), td('e'), td('f')), tr(td('g'), td('h'), td('i')));

let editor: Editor;

function open(content: JSONContent): Editor {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: createSchemaExtensions(),
    content: { type: 'doc', content: [content, p('sau')] },
  });

  return editor;
}

/** Puts the caret at the start of the text `text`. */
function caretAt(text: string): void {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text === text) {
      at = pos;
    }
  });
  editor.commands.setTextSelection(at);
}

/** The cell position just before the cell holding `text`. */
function cellBefore(text: string): number {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && (node.type.name === 'tableCell' || node.type.name === 'tableHeader') && node.textContent === text) {
      at = pos;
    }
  });

  return at;
}

const rows = () => (editor.getJSON().content?.[0]?.content ?? []) as JSONContent[];
const cellsOf = (row: number) => rows()[row]?.content ?? [];
const texts = (cell: JSONContent | undefined) => (cell?.content ?? []).map((block) => block.content?.[0]?.text ?? '');
/** The row and the column of the caret's cell, counted in its row's cells. */
const caretCell = () => {
  const { $head } = editor.state.selection;

  return [$head.index(1), $head.index(2)];
};

describe('table helpers', () => {
  beforeAll(() => {
    // ProseMirror measures layout that jsdom does not compute.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => editor.destroy());

  it('says nothing outside a table, and what the caret cell is inside one', () => {
    open(GRID);
    caretAt('sau');
    expect(tableState(editor.state)).toBeNull();

    caretAt('e');
    expect(tableState(editor.state)).toEqual({
      headerRow: true,
      headerColumn: false,
      align: null,
      width: 'auto',
      cellRange: false,
      canMergeRight: true,
      canMergeDown: true,
      canMergeRange: false,
      canSplit: false,
      canDeleteRow: true,
      canDeleteColumn: true,
      borderless: false,
      compact: false,
      verticalAlign: null,
      background: null,
      color: null,
    });

    caretAt('i');
    expect(tableState(editor.state)).toEqual(expect.objectContaining({ canMergeRight: false, canMergeDown: false }));
  });

  it('merges a cell with the one to its right, and keeps the caret in it', () => {
    open(GRID);
    caretAt('d');

    expect(mergeCell(editor.chain(), 'right').run()).toBe(true);

    expect(cellsOf(1)).toHaveLength(2);
    expect(cellsOf(1)[0]?.attrs).toEqual(expect.objectContaining({ colspan: 2, rowspan: 1 }));
    expect(texts(cellsOf(1)[0])).toEqual(['d', 'e']);
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(tableState(editor.state)?.canSplit).toBe(true);

    // Split again: three cells, as before, and the caret in the first.
    expect(splitCell(editor.chain()).run()).toBe(true);
    expect(cellsOf(1)).toHaveLength(3);
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(tableState(editor.state)).toEqual(expect.objectContaining({ cellRange: false, canSplit: false }));
  });

  it('merges a cell with the one below it', () => {
    open(GRID);
    caretAt('e');

    expect(mergeCell(editor.chain(), 'down').run()).toBe(true);

    expect(cellsOf(1)[1]?.attrs).toEqual(expect.objectContaining({ colspan: 1, rowspan: 2 }));
    expect(texts(cellsOf(1)[1])).toEqual(['e', 'h']);
    expect(cellsOf(2)).toHaveLength(2);
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
  });

  it('offers a merge only where the pair makes a rectangle', () => {
    // b spans two columns: merging a downwards would cut through it.
    open(table(tr(td('a'), td('b', { colspan: 2 })), tr(td('c', { colspan: 2 }), td('x'))));
    caretAt('a');

    expect(tableState(editor.state)).toEqual(expect.objectContaining({ canMergeRight: true, canMergeDown: false }));
    expect(mergeCell(editor.chain(), 'down').run()).toBe(false);
    expect(cellsOf(0)).toHaveLength(2);
  });

  it('merges exactly the pair, never the cells around it', () => {
    // b spans two rows: a and b would make a 2 × 2 rectangle that takes in c.
    open(table(tr(td('a'), td('b', { rowspan: 2 })), tr(td('c'))));
    caretAt('a');

    expect(tableState(editor.state)?.canMergeRight).toBe(false);
    expect(mergeCell(editor.chain(), 'right').run()).toBe(false);
    expect(rows().map((row) => row.content?.length)).toEqual([2, 1]);

    // Below a is a cell two columns wide: the same, downwards.
    editor.destroy();
    open(table(tr(td('a'), td('x')), tr(td('c', { colspan: 2 }))));
    caretAt('a');
    expect(tableState(editor.state)?.canMergeDown).toBe(false);
    expect(mergeCell(editor.chain(), 'down').run()).toBe(false);
    expect(rows().map((row) => row.content?.length)).toEqual([2, 1]);
  });

  it("offers no delete for a table's only row or column, and no split for a range", () => {
    open(table(tr(td('a', { colspan: 2 }))));
    caretAt('a');
    expect(tableState(editor.state)).toEqual(
      expect.objectContaining({ canDeleteRow: false, canDeleteColumn: false, canSplit: true }),
    );

    editor.destroy();
    open(GRID);
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellBefore('d'), cellBefore('e'))),
    );
    expect(tableState(editor.state)).toEqual(expect.objectContaining({ cellRange: true, canSplit: false }));
  });

  it('merges a range of selected cells as one', () => {
    open(GRID);
    const selection = CellSelection.create(editor.state.doc, cellBefore('d'), cellBefore('f'));
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    expect(tableState(editor.state)).toEqual(
      expect.objectContaining({ cellRange: true, canMergeRange: true, canMergeRight: false }),
    );

    expect(mergeCellRange(editor.chain()).run()).toBe(true);

    expect(cellsOf(1)).toHaveLength(1);
    expect(cellsOf(1)[0]?.attrs).toEqual(expect.objectContaining({ colspan: 3 }));
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
  });

  it('sets a column to a width in every row, then back to automatic', () => {
    open(GRID);
    caretAt('e');

    setColumnWidth(editor.chain(), COLUMN_WIDTHS.narrow).run();

    expect(rows().map((row) => row.content?.[1]?.attrs?.['colwidth'])).toEqual([[100], [100], [100]]);
    expect(rows().map((row) => row.content?.[0]?.attrs?.['colwidth'])).toEqual([null, null, null]);
    expect(tableState(editor.state)?.width).toBe('narrow');

    setColumnWidth(editor.chain(), null).run();

    expect(rows().map((row) => row.content?.[1]?.attrs?.['colwidth'])).toEqual([null, null, null]);
    expect(tableState(editor.state)?.width).toBe('auto');
  });

  it("changes only this column's entry in a cell spanning several", () => {
    open(table(tr(th('A', { colspan: 2, colwidth: [50, 60] })), tr(td('d'), td('e'))));
    caretAt('e');
    expect(tableState(editor.state)?.width).toBe('custom');

    setColumnWidth(editor.chain(), COLUMN_WIDTHS.wide).run();

    expect(cellsOf(0)[0]?.attrs?.['colwidth']).toEqual([50, 280]);
    expect(cellsOf(1)[1]?.attrs?.['colwidth']).toEqual([280]);
    // The other column keeps its width; prosemirror-tables' fixTables evens
    // it out across the rows once the table changes.
    expect(cellsOf(1)[0]?.attrs?.['colwidth']).toEqual([50]);
    expect(tableState(editor.state)?.width).toBe('wide');
  });

  it("reads a cell's alignment and the header column", () => {
    open(table(tr(th('A'), th('B')), tr(th('c'), td('d', { align: 'center' }))));
    caretAt('d');

    expect(tableState(editor.state)).toEqual(
      expect.objectContaining({ headerRow: true, headerColumn: true, align: 'center' }),
    );

    editor.chain().setCellAttribute('align', 'right').run();
    expect(tableState(editor.state)?.align).toBe('right');
  });

  it("reads schema 2's presentation: the table's, and a cell's own, a range's head's", () => {
    open(
      table(
        tr(th('A', { background: 'yellow', color: 'red', verticalAlign: 'bottom' }), th('B')),
        tr(td('c'), td('d', { verticalAlign: 'top' })),
      ),
    );
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(0, undefined, {
        ...editor.state.doc.child(0).attrs,
        borderless: true,
        compact: true,
      }),
    );
    caretAt('A');
    expect(tableState(editor.state)).toEqual(
      expect.objectContaining({
        borderless: true,
        compact: true,
        verticalAlign: 'bottom',
        background: 'yellow',
        color: 'red',
      }),
    );
    // Top is the default, read as none, as editor-core draws it.
    caretAt('d');
    expect(tableState(editor.state)).toEqual(expect.objectContaining({ verticalAlign: null, background: null }));
  });

  it("sets the table's borders and density in one undo step", () => {
    open(GRID);
    caretAt('e');
    setTableAttrs(editor.chain(), { borderless: true }).run();
    // Its own undo step: history would group two quick edits.
    editor.view.dispatch(closeHistory(editor.state.tr));
    setTableAttrs(editor.chain(), { compact: true }).run();
    expect(editor.state.doc.child(0).attrs).toMatchObject({ borderless: true, compact: true });

    editor.commands.undo();
    expect(editor.state.doc.child(0).attrs).toMatchObject({ borderless: true, compact: null });
    caretAt('sau');
    expect(setTableAttrs(editor.chain(), { borderless: null }).run()).toBe(false);
  });

  it("sets the caret's cell, or every cell of a range in one transaction, even when its head has the value", () => {
    open(GRID);
    caretAt('e');
    setCellAttrs(editor.chain(), { background: 'blue' }).run();
    expect(cellsOf(1)[1]?.attrs).toMatchObject({ background: 'blue' });

    // A range whose head (e) already holds "middle".
    setCellAttrs(editor.chain(), { verticalAlign: 'middle' }).run();
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellBefore('d'), cellBefore('e'))),
    );
    const transactions = vi.fn();
    editor.on('transaction', ({ transaction }) => transaction.docChanged && transactions());
    setCellAttrs(editor.chain(), { verticalAlign: 'middle', color: 'red' }).run();

    expect(transactions).toHaveBeenCalledTimes(1);
    expect(cellsOf(1).map((cell) => [cell.attrs?.['verticalAlign'], cell.attrs?.['color']])).toEqual([
      ['middle', 'red'],
      ['middle', 'red'],
      [null, null],
    ]);
    expect(editor.state.selection).toBeInstanceOf(CellSelection);
    editor.commands.undo();
    expect(cellsOf(1).map((cell) => cell.attrs?.['color'])).toEqual([null, null, null]);
  });

  it('adds a row after the last, from a cell of any row, the caret in its first cell, in one undo step', () => {
    open(GRID);
    caretAt('B');

    expect(addLastRow(editor.chain()).run()).toBe(true);
    expect(rows().map((row) => row.content?.map((cell) => cell.content?.[0]?.content?.[0]?.text ?? ''))).toEqual([
      ['A', 'B', 'C'],
      ['d', 'e', 'f'],
      ['g', 'h', 'i'],
      ['', '', ''],
    ]);
    // Of the kind of the row above: cells, not headers.
    expect(cellsOf(3).map((cell) => cell.type)).toEqual(['tableCell', 'tableCell', 'tableCell']);
    expect(caretCell()).toEqual([3, 0]);

    editor.commands.undo();
    expect(rows()).toHaveLength(3);
  });

  it('adds a column after the last, of the kind of the one before it in each row, the caret in its first cell', () => {
    open(GRID);
    caretAt('d');

    expect(addLastColumn(editor.chain()).run()).toBe(true);
    expect(rows().map((row) => row.content?.[3]?.type)).toEqual(['tableHeader', 'tableCell', 'tableCell']);
    expect(rows().map((row) => texts(row.content?.[3]))).toEqual([[''], [''], ['']]);
    expect(caretCell()).toEqual([0, 3]);

    editor.commands.undo();
    expect(rows().map((row) => row.content?.length)).toEqual([3, 3, 3]);
  });

  it('adds no row or column outside a table, nor to an uneven one, which runOnTable repairs first', () => {
    open(GRID);
    caretAt('sau');
    const before = editor.state.doc;
    expect(addLastRow(editor.chain()).run()).toBe(false);
    expect(addLastColumn(editor.chain()).run()).toBe(false);
    expect(editor.state.doc).toBe(before);

    // A row short of a cell: its map points the missing cell at another.
    editor.destroy();
    open(table(tr(td('a'), td('b')), tr(td('c'))));
    caretAt('a');
    const uneven = editor.state.doc;
    expect(addLastRow(editor.chain()).run()).toBe(false);
    expect(addLastColumn(editor.chain()).run()).toBe(false);
    expect(editor.state.doc).toBe(uneven);
    expect(caretCell()).toEqual([0, 0]);
  });

  it('describes a cell the caret is not in, as tableState would with the caret in it, and never as a range', () => {
    open(GRID);
    caretAt('e');
    const caretIn = tableState(editor.state);
    caretAt('sau');
    expect(tableStateAt(editor.state, cellBefore('e'))).toEqual(caretIn);

    // The selection's range is not the cell's.
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellBefore('d'), cellBefore('e'))),
    );
    expect(tableStateAt(editor.state, cellBefore('d'))).toEqual(
      expect.objectContaining({ cellRange: false, canMergeRight: true, canMergeRange: false, canSplit: false }),
    );
    expect(tableStateAt(editor.state, cellBefore('A'))).toEqual(expect.objectContaining({ headerRow: true }));
  });

  it('describes nothing where no cell starts', () => {
    open(GRID);
    const inCell = cellBefore('e') + 1;
    for (const pos of [-1, 0, 1, inCell, editor.state.doc.content.size, editor.state.doc.content.size + 5]) {
      expect(tableStateAt(editor.state, pos)).toBeNull();
    }
  });
});
