import type { ChainedCommands } from '@tiptap/core';

import type { IconName } from '../models/icon-name.model.js';
import type { TableAction } from '../models/table-action.model.js';
import type { TableState } from '../models/table-state.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';
import { tableActions } from './table-actions.js';

/** The dock's rows for a table: its own, and one each for the row, the column and the cell. */
export type TableDockRow = 'table' | 'table-row' | 'table-column' | 'table-cell';

interface TableRowsProps {
  row: TableDockRow;
  table: TableState;
  /** Where schema 2 may be written: the table's borders and density, a cell's colors and vertical alignment. */
  layout: boolean;
  /** Opens the cell colors sheet. */
  onCellColors: () => void;
  /** Runs a command on a focused chain, so the keyboard stays up. */
  run: (command: (chain: ChainedCommands) => ChainedCommands) => unknown;
  /** Swaps the dock's row in place; 'text' leaves the table rows. */
  onRow: (row: TableDockRow | 'text') => void;
  translate: EditorTranslate;
}

/** How a row shows an action: its words beside the icon, another icon or none, another name. */
interface Look {
  key?: string;
  text?: string;
  icon?: IconName | null;
  label?: string;
  active?: boolean;
}

/**
 * A table's controls, as rows swapped into the dock in place, like `Aa`: the
 * table's row (in words, first: ＋ a row below, ＋ a column right, delete
 * this row, delete this column; then the row, column and cell rows, each
 * marked as opening one; deleting the table last), then one row each for
 * the row, the column and the cell. Every button keeps the keyboard up.
 * Actions an icon cannot explain also show their name. Where schema 2 may
 * be written (`layout`), the table's row also turns its borders off and
 * makes it compact, and the cell's sets its vertical alignment and its
 * colors (a sheet): for each selected cell, one transaction. The actions
 * are the table sheet's (tableActions): the same commands, names and
 * states.
 */
export function TableRows({ row, table, layout, onCellColors, run, onRow, translate: t }: TableRowsProps) {
  const actions = tableActions(table, layout, t);
  const press = (action: TableAction) => (action.run === 'cell-colors' ? onCellColors() : run(action.run));
  const show = (action: TableAction, look: Look = {}) => {
    const glyph = look.icon === undefined ? action.icon : look.icon;

    return (
      <DockButton
        key={look.key}
        label={look.label ?? action.label}
        text={look.text}
        pressed={action.pressed}
        active={look.active}
        disabled={action.disabled}
        disabledReason={action.disabledReason}
        onPress={() => press(action)}>
        {glyph ? <Icon name={glyph} /> : null}
      </DockButton>
    );
  };
  const named = (action: TableAction, look: Look = {}) => show(action, { text: action.label, ...look });
  const back = (to: TableDockRow | 'text') => (
    <DockButton label={t('rich-editor.back', 'Back')} onPress={() => onRow(to)}>
      <Icon name="arrow_back" />
    </DockButton>
  );
  const divider = <span className="zre-dock__divider" aria-hidden="true" />;

  if (row === 'table-row') {
    return (
      <>
        {back('table')}
        {show(actions.rowAbove)}
        {show(actions.rowBelow)}
        {named(actions.headerRow)}
        {named(actions.deleteRow)}
      </>
    );
  }

  if (row === 'table-column') {
    return (
      <>
        {back('table')}
        {show(actions.columnLeft)}
        {show(actions.columnRight)}
        {named(actions.headerColumn)}
        {divider}
        {actions.widths.map((width) =>
          named(width, {
            key: width.label,
            label: t('rich-editor.table-width-option', 'Column width: {{ width }}', { width: width.label }),
          }),
        )}
        {divider}
        {named(actions.deleteColumn)}
      </>
    );
  }

  if (row === 'table-cell') {
    return (
      <>
        {back('table')}
        {table.cellRange ? (
          named(actions.mergeRange)
        ) : (
          <>
            {named(actions.mergeRight)}
            {named(actions.mergeDown)}
          </>
        )}
        {named(actions.split)}
        {divider}
        {actions.aligns.map((align) => show(align, { key: align.label }))}
        {actions.cellColors && (
          <>
            {divider}
            {actions.verticalAligns.map((align) => show(align, { key: align.label }))}
            {show(actions.cellColors, { active: Boolean(table.background ?? table.color) })}
          </>
        )}
      </>
    );
  }

  return (
    <>
      {back('text')}
      {show(actions.rowBelow, { text: t('rich-editor.table-row', 'Row'), icon: 'add' })}
      {show(actions.columnRight, { text: t('rich-editor.table-column', 'Column'), icon: 'add' })}
      {named(actions.deleteRow, { icon: null })}
      {named(actions.deleteColumn, { icon: null })}
      {divider}
      <DockButton
        label={t('rich-editor.table-row', 'Row')}
        text={t('rich-editor.table-row', 'Row')}
        opens
        onPress={() => onRow('table-row')}
      />
      <DockButton
        label={t('rich-editor.table-column', 'Column')}
        text={t('rich-editor.table-column', 'Column')}
        opens
        onPress={() => onRow('table-column')}
      />
      <DockButton
        label={t('rich-editor.table-cell', 'Cell')}
        text={t('rich-editor.table-cell', 'Cell')}
        opens
        onPress={() => onRow('table-cell')}
      />
      {actions.borderless && actions.compact && (
        <>
          {divider}
          {show(actions.borderless)}
          {show(actions.compact)}
        </>
      )}
      {divider}
      {named(actions.deleteTable)}
    </>
  );
}
