import type { CellVerticalAlign, PaletteToken } from '@codertapsu/editor-core';

import type { ColumnWidth } from './column-width.model.js';
import type { TableCellAlign } from './table-cell-align.model.js';

/** The table under the caret, as the dock shows it. Plain values only: compared on every transaction. */
export interface TableState {
  /** Every cell of the first row is a header. */
  headerRow: boolean;
  /** Every cell of the first column is a header. */
  headerColumn: boolean;
  align: TableCellAlign | null;
  width: ColumnWidth;
  /** Several cells are selected (a drag with a mouse): they merge as one. */
  cellRange: boolean;
  /** The cell to the right spans exactly this cell's rows: the two make a rectangle. */
  canMergeRight: boolean;
  /** The cell below spans exactly this cell's columns: the two make a rectangle. */
  canMergeDown: boolean;
  canMergeRange: boolean;
  /** One cell, spanning more than one row or column. */
  canSplit: boolean;
  /** Not the table's only row: prosemirror-tables never deletes that one. */
  canDeleteRow: boolean;
  /** Not the table's only column. */
  canDeleteColumn: boolean;
  /** The table's presentation (schema 2): without borders, compact. */
  borderless: boolean;
  compact: boolean;
  /** The cell's own (schema 2), a range's head cell's: its vertical alignment, null at the top. */
  verticalAlign: CellVerticalAlign | null;
  /** Its background and text color (schema 2): palette tokens, null for none. */
  background: PaletteToken | null;
  color: PaletteToken | null;
}
