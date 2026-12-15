import { useState } from 'react';

import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';

/** The picker's bounds. Rows and columns can still be added once the table is in. */
export const TABLE_SIZE_LIMITS = { rows: 30, cols: 12 } as const;

export interface TableSize {
  rows: number;
  cols: number;
  withHeaderRow: boolean;
}

interface TableSizePickerProps {
  /** A finger: a 6 × 6 grid of 44px cells, then Insert. A mouse: 8 × 8, previewed on hover, a click inserts. */
  coarse: boolean;
  onInsert: (size: TableSize) => void;
  translate: EditorTranslate;
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(1, value));

/**
 * Rows or columns, one at a time. At a limit its button stays focusable
 * (aria-disabled, the press ignored): a disabled button under focus would
 * drop focus out of the sheet, and its Tab and Escape handling with it.
 */
function Stepper(props: {
  label: string;
  fewer: string;
  more: string;
  value: number;
  max: number;
  /** By one up or down, from the latest value: two quick taps make two steps. */
  onStep: (delta: 1 | -1) => void;
}) {
  const atMin = props.value <= 1;
  const atMax = props.value >= props.max;

  return (
    <div className="zre-stepper" role="group" aria-label={props.label}>
      <span className="zre-stepper__label" aria-hidden="true">
        {props.label}
      </span>
      <div className="zre-stepper__controls">
        <button
          type="button"
          className="zre-stepper__button"
          aria-label={props.fewer}
          aria-disabled={atMin || undefined}
          onClick={() => !atMin && props.onStep(-1)}>
          <Icon name="remove" />
        </button>
        <output className="zre-stepper__value">{props.value}</output>
        <button
          type="button"
          className="zre-stepper__button"
          aria-label={props.more}
          aria-disabled={atMax || undefined}
          onClick={() => !atMax && props.onStep(1)}>
          <Icon name="add" />
        </button>
      </div>
    </div>
  );
}

/**
 * Rows × columns for a new table. The grid is for pointing (hidden from
 * screen readers, out of the Tab order); the steppers reach the same sizes
 * and beyond, by keyboard and screen reader too. Any size can still grow or
 * shrink later from the dock's table row. Compact on purpose: on a phone
 * the sheet is at most 70% of the screen, and Insert must stay in view.
 */
export function TableSizePicker({ coarse, onInsert, translate: t }: TableSizePickerProps) {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [withHeaderRow, setWithHeaderRow] = useState(true);
  const [hover, setHover] = useState<{ rows: number; cols: number } | null>(null);
  const grid = coarse ? 6 : 8;
  const shown = hover ?? { rows, cols };

  return (
    <div className="zre-table-size">
      <div
        className={`zre-table-size__grid zre-table-size__grid--${grid}`}
        aria-hidden="true"
        onPointerLeave={() => setHover(null)}>
        {Array.from({ length: grid * grid }, (_, index) => {
          const row = Math.floor(index / grid) + 1;
          const col = (index % grid) + 1;

          return (
            <button
              key={index}
              type="button"
              tabIndex={-1}
              className="zre-table-size__cell"
              data-on={row <= shown.rows && col <= shown.cols ? '' : undefined}
              onPointerEnter={coarse ? undefined : () => setHover({ rows: row, cols: col })}
              onClick={() => {
                if (coarse) {
                  setRows(row);
                  setCols(col);
                } else {
                  onInsert({ rows: row, cols: col, withHeaderRow });
                }
              }}
            />
          );
        })}
      </div>
      <div className="zre-table-size__steppers">
        <Stepper
          label={t('rich-editor.table-rows', 'Rows')}
          fewer={t('rich-editor.table-fewer-rows', 'Fewer rows')}
          more={t('rich-editor.table-more-rows', 'More rows')}
          value={rows}
          max={TABLE_SIZE_LIMITS.rows}
          onStep={(delta) => setRows((value) => clamp(value + delta, TABLE_SIZE_LIMITS.rows))}
        />
        <Stepper
          label={t('rich-editor.table-columns', 'Columns')}
          fewer={t('rich-editor.table-fewer-columns', 'Fewer columns')}
          more={t('rich-editor.table-more-columns', 'More columns')}
          value={cols}
          max={TABLE_SIZE_LIMITS.cols}
          onStep={(delta) => setCols((value) => clamp(value + delta, TABLE_SIZE_LIMITS.cols))}
        />
      </div>
      <div className="zre-table-size__actions">
        <label className="zre-table-size__header">
          <input
            type="checkbox"
            checked={withHeaderRow}
            onChange={(event) => setWithHeaderRow(event.currentTarget.checked)}
          />
          <span>{t('rich-editor.table-header-row', 'Header row')}</span>
        </label>
        {/* Names what a click inserts: the size under the mouse, else the chosen one. */}
        <button
          type="button"
          className="zre-table-size__insert"
          onClick={() => onInsert({ rows, cols, withHeaderRow })}>
          {t('rich-editor.table-insert', 'Insert {{ rows }} × {{ cols }} table', shown)}
        </button>
      </div>
      {/* The size as it changes, said whole ("Rows: 4, columns: 5"), not a bare "4". */}
      <p className="zre-visually-hidden" role="status">
        {t('rich-editor.table-size-status', 'Rows: {{ rows }}, columns: {{ cols }}', { rows, cols })}
      </p>
    </div>
  );
}
