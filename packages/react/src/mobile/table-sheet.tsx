import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

import type { TableAction } from '../models/table-action.model.js';
import type { TableState } from '../models/table-state.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { swallowEscapeKeyup, wrapTab } from './insert-sheet.js';
import { tableActions } from './table-actions.js';

interface TableSheetProps {
  /** The sheet's cell, as the dock shows the caret's (tableStateAt); null while the sheet is closed. */
  table: TableState | null;
  /** Where schema 2 may be written: the table's borders and density, a cell's colors. */
  layout: boolean;
  /** Runs an action on the sheet's cell, closing the sheet. */
  onAction: (action: TableAction) => void;
  onClose: () => void;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  translate: EditorTranslate;
}

/**
 * A table's actions for one cell, in words, from the "Bảng ▾" handle under
 * the table: its row (insert above or below, header row, delete), its
 * column (insert left or right, header column, delete), the cell (merge
 * right or down, split, colors) and the table (no borders, compact,
 * delete). The same actions as the dock's table rows (tableActions); the
 * table's cell, row and column stay marked while it is open (TableControls).
 *
 * It works with the keyboard down and brings none: the root acts on the
 * cell without giving the editor focus. A modal dialog: focus starts on its
 * first action and stays inside (Tab wraps); Escape, Close and a tap
 * outside close it. An action that cannot be taken now says so, and why
 * where there is a reason to give.
 */
export function TableSheet({ table, layout, onAction, onClose, container, translate: t }: TableSheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const ids = useId();
  const open = table !== null;

  useEffect(() => {
    if (open) {
      panel.current?.querySelector<HTMLElement>('.zre-table-sheet__action')?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!table) {
    return null;
  }

  const actions = tableActions(table, layout, t);
  const sections: { title: string; actions: (TableAction | null)[] }[] = [
    {
      title: t('rich-editor.table-row', 'Row'),
      actions: [actions.rowAbove, actions.rowBelow, actions.headerRow, actions.deleteRow],
    },
    {
      title: t('rich-editor.table-column', 'Column'),
      actions: [actions.columnLeft, actions.columnRight, actions.headerColumn, actions.deleteColumn],
    },
    {
      title: t('rich-editor.table-cell', 'Cell'),
      actions: [actions.mergeRight, actions.mergeDown, actions.split, actions.cellColors],
    },
    {
      title: t('rich-editor.insert-table', 'Table'),
      actions: [actions.borderless, actions.compact, actions.deleteTable],
    },
  ];
  const title = t('rich-editor.table-options', 'Table options');

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      swallowEscapeKeyup();
      onClose();

      return;
    }
    wrapTab(event, panel.current);
  };

  return createPortal(
    <div className="zre-sheet" role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={onClose} />
      <div ref={panel} className="zre-sheet__panel">
        <div className="zre-sheet__header">
          <strong className="zre-sheet__title">{title}</strong>
          <button type="button" className="zre-sheet__close" onClick={onClose}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        {sections.map((section, index) => (
          <section key={section.title} className="zre-table-sheet__section">
            <p id={`${ids}-${index}`} className="zre-table-sheet__label">
              {section.title}
            </p>
            <div className="zre-table-sheet__actions" role="group" aria-labelledby={`${ids}-${index}`}>
              {section.actions.map((action, place) => {
                if (!action) {
                  return null;
                }
                const reason = action.disabled ? action.disabledReason : undefined;
                const reasonId = `${ids}-${index}-${place}`;

                return (
                  <button
                    key={action.label}
                    type="button"
                    className="zre-table-sheet__action"
                    aria-label={action.label}
                    aria-pressed={action.pressed}
                    aria-disabled={action.disabled || undefined}
                    aria-describedby={reason ? reasonId : undefined}
                    onClick={action.disabled ? undefined : () => onAction(action)}>
                    {action.icon && <Icon name={action.icon} />}
                    <span className="zre-table-sheet__name" aria-hidden="true">
                      {action.label}
                      {reason && (
                        <span id={reasonId} className="zre-table-sheet__reason">
                          {reason}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>,
    container,
  );
}
