import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject, useRef } from 'react';
import { createPortal } from 'react-dom';

import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { swallowEscapeKeyup, wrapTab } from './insert-sheet.js';
import { followVisibleViewport } from './keyboard.js';

interface SheetShellProps {
  /** Names the dialog, and heads it. */
  title: string;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /**
   * The sheet holds a field, so it rides the keyboard as the link sheet does.
   * Any other sheet opens with the keyboard down, in its place.
   */
  keyboard?: boolean;
  /**
   * More room, for a sheet that shows a whole document (version history):
   * 'large' is a large dialog wherever it opens, 'full' the whole screen, as
   * on a phone. Either keeps its header in place while what is under it
   * scrolls. Without it, a bottom sheet on a phone and a centred dialog from
   * 640px wide.
   */
  size?: 'large' | 'full';
  /** A step back inside the sheet, from a view it opened: a Back button before the title. */
  onBack?: () => void;
  /** Controls for the whole sheet, in its header between the title and Close ("Save this version"). */
  actions?: ReactNode;
  /** Close, Escape or a tap outside. */
  onClose: () => void;
  /** A tap outside, for a sheet that does not always close on one. */
  onPressOutside?: () => void;
  /** The panel: where the sheet puts focus on opening, and what Tab stays inside. */
  panelRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  translate: EditorTranslate;
}

/**
 * The frame the sheets share: a modal dialog named by its title, over a
 * backdrop a tap closes, with Close in its header (and Back, from a view the
 * sheet opened). Tab stays inside, and Escape closes the sheet without also
 * closing an overlay of the page the editor sits in (swallowEscapeKeyup). A
 * bottom sheet on a phone, a centred dialog from 640px wide (editor.scss),
 * or larger (`size`). What it holds, and where focus starts, are the sheet's
 * own.
 */
export function SheetShell({
  title,
  container,
  keyboard = false,
  size,
  onBack,
  actions,
  onClose,
  onPressOutside = onClose,
  panelRef,
  children,
  translate: t,
}: SheetShellProps) {
  const ownPanel = useRef<HTMLDivElement>(null);
  const panel = panelRef ?? ownPanel;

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

  const modifiers = [keyboard && 'zre-sheet--keyboard', size && `zre-sheet--${size}`].filter(Boolean);

  return createPortal(
    <div
      ref={keyboard ? followVisibleViewport : undefined}
      className={['zre-sheet', ...modifiers].join(' ')}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={onKeyDown}>
      {/* The close button in the header is the keyboard's way out; a tap outside is the finger's. */}
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={onPressOutside} />
      <div ref={panel} className="zre-sheet__panel">
        <div className="zre-sheet__header">
          {onBack && (
            <button
              type="button"
              className="zre-sheet__back"
              aria-label={t('rich-editor.back', 'Back')}
              onClick={onBack}>
              <Icon name="arrow_back" />
            </button>
          )}
          <strong className="zre-sheet__title">{title}</strong>
          {actions}
          <button type="button" className="zre-sheet__close" onClick={onClose}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        {children}
      </div>
    </div>,
    container,
  );
}
