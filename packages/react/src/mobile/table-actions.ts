import { deletingIn } from '../editor/deleted.js';
import {
  COLUMN_WIDTHS,
  mergeCell,
  mergeCellRange,
  setCellAttrs,
  setColumnWidth,
  setTableAttrs,
  splitCell,
} from '../editor/table.js';
import type { ColumnWidthPreset } from '../models/column-width-preset.model.js';
import type { IconName } from '../models/icon-name.model.js';
import type { TableAction } from '../models/table-action.model.js';
import type { TableCellAlign } from '../models/table-cell-align.model.js';
import type { TableState } from '../models/table-state.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

const ALIGNS: readonly { align: TableCellAlign; icon: IconName; key: string; label: string }[] = [
  { align: 'left', icon: 'format_align_left', key: 'rich-editor.table-align-left', label: 'Align left' },
  { align: 'center', icon: 'format_align_center', key: 'rich-editor.table-align-center', label: 'Align center' },
  { align: 'right', icon: 'format_align_right', key: 'rich-editor.table-align-right', label: 'Align right' },
];

const VERTICAL_ALIGNS: readonly { align: 'top' | 'middle' | 'bottom'; icon: IconName; key: string; label: string }[] = [
  { align: 'top', icon: 'vertical_align_top', key: 'rich-editor.table-valign-top', label: 'Align top' },
  { align: 'middle', icon: 'vertical_align_center', key: 'rich-editor.table-valign-middle', label: 'Align middle' },
  { align: 'bottom', icon: 'vertical_align_bottom', key: 'rich-editor.table-valign-bottom', label: 'Align bottom' },
];

const WIDTHS: readonly { width: ColumnWidthPreset | 'auto'; key: string; text: string }[] = [
  { width: 'narrow', key: 'rich-editor.table-width-narrow', text: 'Narrow' },
  { width: 'normal', key: 'rich-editor.table-width-normal', text: 'Normal' },
  { width: 'wide', key: 'rich-editor.table-width-wide', text: 'Wide' },
  { width: 'auto', key: 'rich-editor.table-width-auto', text: 'Auto' },
];

/**
 * A table's actions for one cell: what the dock's table rows and the
 * table's sheet both draw, so the two never differ in what an action does,
 * when it is unavailable, or what it is called. Each says what it does to
 * the table its caller acts on (the caret's, or the sheet's cell): a
 * command on a chain, run through runOnTable, or the cell colors sheet.
 * Deletes are marked (deletingIn), so their notice offers Undo. Where
 * schema 2 may be written (`layout`), there are also the table's borders
 * and density, and a cell's vertical alignment and colors.
 */
export function tableActions(table: TableState, layout: boolean, t: EditorTranslate) {
  // Left is the default: choosing it, or the alignment already set, clears it.
  const align = table.align ?? 'left';
  const action = (fields: TableAction): TableAction => fields;

  return {
    rowAbove: action({
      label: t('rich-editor.table-row-above', 'Insert row above'),
      icon: 'add_row_above',
      run: (c) => c.addRowBefore(),
    }),
    rowBelow: action({
      label: t('rich-editor.table-row-below', 'Insert row below'),
      icon: 'add_row_below',
      run: (c) => c.addRowAfter(),
    }),
    headerRow: action({
      label: t('rich-editor.table-header-row', 'Header row'),
      icon: 'table_rows',
      pressed: table.headerRow,
      run: (c) => c.toggleHeaderRow(),
    }),
    deleteRow: action({
      label: t('rich-editor.table-delete-row', 'Delete row'),
      icon: 'delete',
      disabled: !table.canDeleteRow,
      disabledReason: t('rich-editor.table-only-row', 'The table has only this row: delete the table instead.'),
      run: (c) => deletingIn(c.deleteRow(), 'row'),
    }),
    columnLeft: action({
      label: t('rich-editor.table-column-left', 'Insert column left'),
      icon: 'add_column_left',
      run: (c) => c.addColumnBefore(),
    }),
    columnRight: action({
      label: t('rich-editor.table-column-right', 'Insert column right'),
      icon: 'add_column_right',
      run: (c) => c.addColumnAfter(),
    }),
    headerColumn: action({
      label: t('rich-editor.table-header-column', 'Header column'),
      icon: 'view_column',
      pressed: table.headerColumn,
      run: (c) => c.toggleHeaderColumn(),
    }),
    deleteColumn: action({
      label: t('rich-editor.table-delete-column', 'Delete column'),
      icon: 'delete',
      disabled: !table.canDeleteColumn,
      disabledReason: t('rich-editor.table-only-column', 'The table has only this column: delete the table instead.'),
      run: (c) => deletingIn(c.deleteColumn(), 'column'),
    }),
    /** The column's widths, each named in words; "Auto" sizes it to its content. */
    widths: WIDTHS.map(({ width, key, text }) =>
      action({
        label: t(key, text),
        pressed: table.width === width,
        run: (c) => setColumnWidth(c, width === 'auto' ? null : COLUMN_WIDTHS[width]),
      }),
    ),
    mergeRight: action({
      label: t('rich-editor.table-merge-right', 'Merge right'),
      icon: 'cell_merge',
      disabled: !table.canMergeRight,
      run: (c) => mergeCell(c, 'right'),
    }),
    mergeDown: action({
      label: t('rich-editor.table-merge-down', 'Merge down'),
      icon: 'cell_merge',
      disabled: !table.canMergeDown,
      run: (c) => mergeCell(c, 'down'),
    }),
    /** For a range of cells (a drag with a mouse) instead of the two above. */
    mergeRange: action({
      label: t('rich-editor.table-merge-cells', 'Merge cells'),
      icon: 'cell_merge',
      disabled: !table.canMergeRange,
      run: (c) => mergeCellRange(c),
    }),
    split: action({
      label: t('rich-editor.table-split-cell', 'Split cell'),
      icon: 'call_split',
      disabled: !table.canSplit,
      run: (c) => splitCell(c),
    }),
    aligns: ALIGNS.map(({ align: value, icon, key, label }) =>
      action({
        label: t(key, label),
        icon,
        pressed: align === value,
        run: (c) => c.setCellAttribute('align', value === 'left' || value === align ? null : value),
      }),
    ),
    verticalAligns: layout
      ? VERTICAL_ALIGNS.map(({ align: value, icon, key, label }) =>
          action({
            label: t(key, label),
            icon,
            pressed: (table.verticalAlign ?? 'top') === value,
            run: (c) => setCellAttrs(c, { verticalAlign: value === 'top' ? null : value }),
          }),
        )
      : [],
    cellColors: layout
      ? action({
          label: t('rich-editor.table-cell-colors', 'Cell colors'),
          icon: 'format_color_fill',
          run: 'cell-colors',
        })
      : null,
    borderless: layout
      ? action({
          label: t('rich-editor.table-borderless', 'No borders'),
          icon: 'border_clear',
          pressed: table.borderless,
          run: (c) => setTableAttrs(c, { borderless: table.borderless ? null : true }),
        })
      : null,
    compact: layout
      ? action({
          label: t('rich-editor.table-compact', 'Compact'),
          icon: 'density_small',
          pressed: table.compact,
          run: (c) => setTableAttrs(c, { compact: table.compact ? null : true }),
        })
      : null,
    deleteTable: action({
      label: t('rich-editor.table-delete', 'Delete table'),
      icon: 'delete',
      run: (c) => deletingIn(c.deleteTable(), 'table'),
    }),
  };
}
