import { cellVerticalAlign, paletteToken } from '@codertapsu/editor-core';
import type { ChainedCommands, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model';
import { type EditorState, NodeSelection, type Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { cellAround, CellSelection, mergeCells, TableMap } from '@tiptap/pm/tables';

import type { ColumnWidth } from '../models/column-width.model.js';
import type { ColumnWidthPreset } from '../models/column-width-preset.model.js';
import type { TableCellAlign } from '../models/table-cell-align.model.js';
import type { TableState } from '../models/table-state.model.js';

import { insertBlock } from './insert-block.js';
import { isUnevenTable } from './table-repair.js';

/**
 * Tables on a phone: what the dock's table rows show about the cell under the
 * caret, and the few edits Tiptap has no command for — merging a cell with its
 * neighbour (no multi-cell selection by touch), and column widths without a
 * drag handle. Everything else is a Tiptap table command.
 */

/**
 * Column width presets, in CSS pixels; a column without one sizes to its
 * content. Narrow stays wider than a cell's minimum (96px in the editor), or
 * it would look no different from automatic.
 */
export const COLUMN_WIDTHS: Readonly<Record<ColumnWidthPreset, number>> = { narrow: 100, normal: 160, wide: 280 };

const CELL_ALIGNS: ReadonlySet<unknown> = new Set(['left', 'center', 'right']);

const CELL_ROLES: ReadonlySet<unknown> = new Set(['cell', 'header_cell']);

/** True for a table's cell, a header cell too. */
export const isCell = (node: ProseMirrorNode | null | undefined): node is ProseMirrorNode =>
  Boolean(node && CELL_ROLES.has(node.type.spec['tableRole']));

interface CellContext {
  table: ProseMirrorNode;
  tableStart: number;
  map: TableMap;
  /** The cell's position, relative to tableStart. */
  pos: number;
  cell: ProseMirrorNode;
  rect: { left: number; top: number; right: number; bottom: number };
}

/** The cell the selection is in: its head's, for a range of cells. */
function cellOf(selection: Selection): ResolvedPos | null {
  if (selection instanceof CellSelection) {
    return selection.$headCell;
  }
  if (selection instanceof NodeSelection && selection.node.type.spec['tableRole'] === 'cell') {
    return selection.$from;
  }

  return cellAround(selection.$head);
}

function cellContext(selection: Selection): CellContext | null {
  const $cell = cellOf(selection);

  return $cell ? contextAt($cell) : null;
}

/** The cell that starts at `$cell`, in its table. */
function contextAt($cell: ResolvedPos): CellContext | null {
  if ($cell.depth < 1 || $cell.node(-1).type.spec['tableRole'] !== 'table') {
    return null;
  }
  const table = $cell.node(-1);
  const tableStart = $cell.start(-1);
  const map = TableMap.get(table);
  const pos = $cell.pos - tableStart;
  const cell = table.nodeAt(pos);

  return cell ? { table, tableStart, map, pos, cell, rect: map.findCell(pos) } : null;
}

/**
 * The cell right of, or below, the caret's cell (past its spans) that makes a
 * rectangle with it on its own: to the right, one spanning exactly the same
 * rows; below, exactly the same columns. Otherwise null, at the edge too:
 * prosemirror-tables merges every cell in the pair's bounding rectangle, so
 * any other neighbour would take in cells beyond the two.
 */
function partner({ map, rect }: CellContext, direction: 'right' | 'down'): number | null {
  const index =
    direction === 'right'
      ? rect.right < map.width
        ? rect.top * map.width + rect.right
        : -1
      : rect.bottom < map.height
        ? rect.bottom * map.width + rect.left
        : -1;
  const pos = index < 0 ? undefined : map.map[index];
  if (pos === undefined) {
    return null;
  }
  const other = map.findCell(pos);
  const aligned =
    direction === 'right'
      ? other.top === rect.top && other.bottom === rect.bottom
      : other.left === rect.left && other.right === rect.right;

  return aligned ? pos : null;
}

function pairSelection(doc: ProseMirrorNode, context: CellContext, other: number): CellSelection {
  return new CellSelection(doc.resolve(context.tableStart + context.pos), doc.resolve(context.tableStart + other));
}

function columnWidth({ table, map, rect }: CellContext): ColumnWidth {
  // As Tiptap draws the columns: from the cells of the first row.
  const first = map.map[rect.left];
  const cell = first === undefined ? null : table.nodeAt(first);
  if (first === undefined || !cell) {
    return 'auto';
  }
  const widths: unknown = cell.attrs['colwidth'];
  const width = Array.isArray(widths) ? widths[rect.left - map.colCount(first)] : null;
  if (typeof width !== 'number' || width <= 0) {
    return 'auto';
  }
  const preset = (Object.keys(COLUMN_WIDTHS) as ColumnWidthPreset[]).find((name) => COLUMN_WIDTHS[name] === width);

  return preset ?? 'custom';
}

/** The table under the selection, as the dock shows it; null outside a table. */
export function tableState(state: EditorState): TableState | null {
  const context = cellContext(state.selection);
  const { selection } = state;
  const cellRange = selection instanceof CellSelection && selection.$anchorCell.pos !== selection.$headCell.pos;

  return context ? describe(state, context, cellRange) : null;
}

/**
 * The cell that starts at `cellPos`, as tableState shows the caret's: the
 * table sheet's cell, which the caret may have left. Null where no cell
 * starts.
 */
export function tableStateAt(state: EditorState, cellPos: number): TableState | null {
  if (cellPos < 0 || cellPos > state.doc.content.size) {
    return null;
  }
  const $cell = state.doc.resolve(cellPos);
  const context = isCell($cell.nodeAfter) ? contextAt($cell) : null;

  return context ? describe(state, context, false) : null;
}

function describe(state: EditorState, context: CellContext, cellRange: boolean): TableState {
  const { table, map, cell, rect } = context;
  const header = state.schema.nodes['tableHeader'];
  const isHeader = (pos: number | undefined) => pos !== undefined && table.nodeAt(pos)?.type === header;
  const firstColumn = Array.from({ length: map.height }, (_, row) => map.map[row * map.width]);
  const align: unknown = cell.attrs['align'];

  return {
    headerRow: map.map.slice(0, map.width).every(isHeader),
    headerColumn: firstColumn.every(isHeader),
    align: CELL_ALIGNS.has(align) ? (align as TableCellAlign) : null,
    width: columnWidth(context),
    cellRange,
    canMergeRight: !cellRange && partner(context, 'right') !== null,
    canMergeDown: !cellRange && partner(context, 'down') !== null,
    // A range is the selection's: only tableState sees one.
    canMergeRange: cellRange && mergeCells(state),
    // prosemirror-tables splits one cell, never a range.
    canSplit: !cellRange && (Number(cell.attrs['colspan']) > 1 || Number(cell.attrs['rowspan']) > 1),
    canDeleteRow: !(rect.top === 0 && rect.bottom === map.height),
    canDeleteColumn: !(rect.left === 0 && rect.right === map.width),
    // As editor-core draws them: only true is on, and only a token or an alignment it knows.
    borderless: table.attrs['borderless'] === true,
    compact: table.attrs['compact'] === true,
    verticalAlign: cellVerticalAlign(cell.attrs['verticalAlign']),
    background: paletteToken(cell.attrs['background']),
    color: paletteToken(cell.attrs['color']),
  };
}

/** Whether `attrs` would change any of `node`'s attributes. */
const changes = (node: ProseMirrorNode, attrs: Readonly<Record<string, unknown>>): boolean =>
  Object.entries(attrs).some(([key, value]) => node.attrs[key] !== value);

/**
 * Sets attributes of the table the selection is in (schema 2's borders and
 * density): one transaction. The caller writes canonical values: true for
 * an option on, null for off.
 */
export function setTableAttrs(chain: ChainedCommands, attrs: Readonly<Record<string, unknown>>): ChainedCommands {
  return chain.command(({ tr }) => {
    const context = cellContext(tr.selection);
    if (!context) {
      return false;
    }
    if (changes(context.table, attrs)) {
      tr.setNodeMarkup(context.tableStart - 1, undefined, { ...context.table.attrs, ...attrs });
    }

    return true;
  });
}

/**
 * Sets attributes of every selected cell (schema 2's colors and vertical
 * alignment): each cell of a range, else the caret's, in one transaction,
 * the selection kept. Unlike prosemirror-tables' setCellAttr, a range is
 * set whole even when its head cell already holds the value. Canonical
 * values only: a palette token or an alignment, null for the default.
 */
export function setCellAttrs(chain: ChainedCommands, attrs: Readonly<Record<string, unknown>>): ChainedCommands {
  return chain.command(({ tr }) => {
    const { selection } = tr;
    if (selection instanceof CellSelection) {
      selection.forEachCell((cell, pos) => {
        if (changes(cell, attrs)) {
          tr.setNodeMarkup(pos, undefined, { ...cell.attrs, ...attrs });
        }
      });

      return true;
    }
    const $cell = cellOf(selection);
    const cell = $cell?.nodeAfter;
    if (!$cell || !cell) {
      return false;
    }
    if (changes(cell, attrs)) {
      tr.setNodeMarkup($cell.pos, undefined, { ...cell.attrs, ...attrs });
    }

    return true;
  });
}

/** After a merge or a split prosemirror-tables selects cells; a phone wants the caret back. */
function caretIntoCell(tr: Transaction): boolean {
  const { selection } = tr;
  if (selection instanceof CellSelection) {
    tr.setSelection(TextSelection.near(tr.doc.resolve(selection.$anchorCell.pos + 1)));
  }

  return true;
}

/** Merges the caret's cell with the one to its right or below it, keeping the caret in the result. */
export function mergeCell(chain: ChainedCommands, direction: 'right' | 'down'): ChainedCommands {
  return chain
    .command(({ tr }) => {
      const context = cellContext(tr.selection);
      // Never from an uneven table's map (see table-repair): runOnTable repairs it first.
      const other = context && !isUnevenTable(context.table) ? partner(context, direction) : null;
      if (!context || other === null) {
        return false;
      }
      tr.setSelection(pairSelection(tr.doc, context, other));

      return true;
    })
    .mergeCells()
    .command(({ tr }) => caretIntoCell(tr));
}

/** Merges a range of selected cells (a drag with a mouse), keeping the caret in the result. */
export function mergeCellRange(chain: ChainedCommands): ChainedCommands {
  return chain.mergeCells().command(({ tr }) => caretIntoCell(tr));
}

/** Splits a merged cell back into single cells, with the caret in the first of them. */
export function splitCell(chain: ChainedCommands): ChainedCommands {
  return chain.splitCell().command(({ tr }) => caretIntoCell(tr));
}

/**
 * The caret into the cell that covers `row` and `column` of the selection's
 * table, counted from its end when negative. False outside a table, and in
 * an uneven one (see table-repair): runOnTable repairs it first.
 */
function caretAt(tr: Transaction, row: number, column: number): boolean {
  const context = cellContext(tr.selection);
  if (!context || isUnevenTable(context.table)) {
    return false;
  }
  const { map, tableStart } = context;
  const at = map.map[(row < 0 ? map.height + row : row) * map.width + (column < 0 ? map.width + column : column)];
  if (at === undefined) {
    return false;
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(tableStart + at + 1)));

  return true;
}

/**
 * A row after the last of the selection's table (the "＋ Thêm hàng" under
 * it), the caret in its first cell. As the dock's rows, a Tiptap command
 * from the caret's cell: here a cell of the last row. The rest runs only
 * once the caret is there, as a chain of its own on the same transaction,
 * each step reading it as it is then: a chain runs on past a step that
 * fails, so in an uneven table it would add a row after the caret's
 * instead of refusing.
 */
export function addLastRow(chain: ChainedCommands): ChainedCommands {
  return chain.command(
    ({ tr, chain: onSameTransaction }) =>
      caretAt(tr, -1, 0) &&
      onSameTransaction()
        .addRowAfter()
        .command(({ tr: next }) => caretAt(next, -1, 0))
        .scrollIntoView()
        .run(),
  );
}

/** A column after the last of the selection's table (its "＋" at the right edge), the caret in its first cell. */
export function addLastColumn(chain: ChainedCommands): ChainedCommands {
  return chain.command(
    ({ tr, chain: onSameTransaction }) =>
      caretAt(tr, 0, -1) &&
      onSameTransaction()
        .addColumnAfter()
        .command(({ tr: next }) => caretAt(next, 0, -1))
        .scrollIntoView()
        .run(),
  );
}

/**
 * Sets the width of the caret's column — of each column its cell covers — in
 * every row, or back to automatic with null. A cell spanning several columns
 * keeps one width per column (prosemirror-tables' `colwidth`), so only the
 * entry for this column changes.
 */
export function setColumnWidth(chain: ChainedCommands, width: number | null): ChainedCommands {
  return chain.command(({ tr }) => {
    const context = cellContext(tr.selection);
    // Never from an uneven table's map (see table-repair): runOnTable repairs it first.
    if (!context || isUnevenTable(context.table)) {
      return false;
    }
    const { table, tableStart, map, rect } = context;
    const widths = new Map<number, number[]>();
    for (let column = rect.left; column < rect.right; column += 1) {
      for (let row = 0; row < map.height; row += 1) {
        const pos = map.map[row * map.width + column];
        const cell = pos === undefined ? null : table.nodeAt(pos);
        if (pos === undefined || !cell) {
          continue;
        }
        const stored: unknown = cell.attrs['colwidth'];
        const current =
          widths.get(pos) ??
          Array.from({ length: Number(cell.attrs['colspan']) || 1 }, (_, index) =>
            Array.isArray(stored) && typeof stored[index] === 'number' ? (stored[index] as number) : 0,
          );
        current[column - map.colCount(pos)] = width ?? 0;
        widths.set(pos, current);
      }
    }
    // setNodeMarkup keeps every node's size, so the map's positions stay true.
    widths.forEach((colwidth, pos) => {
      const cell = table.nodeAt(pos);
      if (cell) {
        tr.setNodeMarkup(tableStart + pos, null, { ...cell.attrs, colwidth: colwidth.some(Boolean) ? colwidth : null });
      }
    });

    return true;
  });
}

/**
 * A new table of `rows` × `cols`, a header row first if asked, where the
 * caret is (or at `at`), the caret in its first cell: one undo step. As the
 * "+" sheet's other blocks, it takes an empty line's place, else goes after
 * the line, and never into a table (insertBlock). Tiptap's insertTable
 * would split the line at the caret.
 */
export function insertNewTable(
  chain: ChainedCommands,
  { rows, cols, withHeaderRow }: { rows: number; cols: number; withHeaderRow: boolean },
  at?: number,
): ChainedCommands {
  const row = (header: boolean): JSONContent => ({
    type: 'tableRow',
    content: Array.from({ length: cols }, () => ({
      type: header ? 'tableHeader' : 'tableCell',
      content: [{ type: 'paragraph' }],
    })),
  });

  return insertBlock(
    chain,
    { type: 'table', content: Array.from({ length: rows }, (_, index) => row(withHeaderRow && index === 0)) },
    // Into the table, its first row, cell and line.
    (tr, pos) => tr.setSelection(TextSelection.create(tr.doc, pos + 4)),
    at,
  );
}
