import { useEffect, useRef } from 'react';

import { ariaKeys, formatKeys } from '../editor/key-names.js';
import type { MoreItem } from '../models/more-item.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { SheetShell } from './sheet-shell.js';

interface MoreSheetProps {
  open: boolean;
  items: readonly MoreItem[];
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** An entry chosen: the sheet closes, then the entry runs, inside the same tap. */
  onChoose: (item: MoreItem) => void;
  /** Closed with nothing chosen: Close, Escape or a tap outside. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * The "⋯" sheet (More options): the tools for the whole text that this
 * surface offers, one entry each, behind the dock's last button. On a phone
 * it opens with the keyboard down, in its place, as the "+" sheet does.
 * Focus starts on the first entry. An entry a chord also opens shows it at
 * its end, as a menu does.
 */
export function MoreSheet({ open, items, container, onChoose, onClose, translate: t }: MoreSheetProps) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      panel.current?.querySelector<HTMLElement>('.zre-sheet__item')?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <SheetShell
      title={t('rich-editor.more', 'More options')}
      container={container}
      panelRef={panel}
      onClose={onClose}
      translate={t}>
      <ul className="zre-sheet__list">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="zre-sheet__item zre-sheet__item--icon"
              data-item={item.id}
              aria-keyshortcuts={item.keys ? ariaKeys([item.keys]) : undefined}
              onClick={() => onChoose(item)}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {/* Out of its name: aria-keyshortcuts says it to a screen reader. */}
              {item.keys && (
                <kbd className="zre-sheet__keys" aria-hidden="true">
                  {formatKeys(item.keys)}
                </kbd>
              )}
            </button>
          </li>
        ))}
      </ul>
    </SheetShell>
  );
}
