import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';

import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { listOpenAt, swallowEscapeKeyup, wrapTab } from './insert-sheet.js';
import { followVisibleViewport } from './keyboard.js';
import { useFollower } from './use-follower.js';

interface SheetShellProps {
  /** Names the dialog, and heads it. */
  title: string;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /**
   * The sheet holds a field, in any of its views, so it rides the keyboard as
   * the link sheet does: whatever its size, all of it stays in what the
   * keyboard leaves visible. Any other sheet opens with the keyboard down, in
   * its place.
   */
  keyboard?: boolean;
  /**
   * More room, for a sheet that shows a whole document (version history):
   * 'large' is a large dialog wherever it opens, 'full' the whole screen, as
   * on a phone. Either keeps its header in place while what is under it
   * scrolls. Without it, a bottom sheet on a phone and a centred dialog from
   * 640px wide; 'tall' is that too, and may take most of the height, for one
   * that is best seen whole (a month's days).
   */
  size?: 'tall' | 'large' | 'full';
  /** A step back inside the sheet, from a view it opened: a Back button before the title. */
  onBack?: () => void;
  /** Controls for the whole sheet, in its header between the title and Close ("Save this version"). */
  actions?: ReactNode;
  /** A tap outside does nothing: for a sheet that would lose what cannot be had again (a recording). */
  stays?: boolean;
  /** Close, Escape or a tap outside. */
  onClose: () => void;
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
  stays = false,
  onClose,
  panelRef,
  children,
  translate: t,
}: SheetShellProps) {
  const ownPanel = useRef<HTMLDivElement>(null);
  const panel = panelRef ?? ownPanel;
  const follower = useFollower(keyboard ? followVisibleViewport : null);

  const listOpen = useRef(false);

  // A phone draws the tint of what is selected, and its two handles, over everything: over a sheet that covers the text
  // too. The editor keeps its own selection, and puts it back on the page with the focus.
  useLayoutEffect(() => {
    const selection = size === 'full' ? document.getSelection() : null;
    if (selection && !selection.isCollapsed && !panel.current?.contains(selection.anchorNode)) {
      selection.removeAllRanges();
    }
  }, [size, panel]);

  // An iPhone scrolls the page for a field low on the screen, though this sheet is over all of it. Nobody saw it go: it
  // is back where it was as the sheet closes.
  const place = useRef<number | null>(null);
  useLayoutEffect(() => {
    place.current ??= window.scrollY;
  }, []);
  const close = () => {
    if (size === 'full' && place.current !== null && window.scrollY !== place.current) {
      window.scrollTo({ top: place.current, behavior: 'instant' });
    }
    onClose();
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    // The sheet may hold an editor: its Tab may indent, and its Escape close a list.
    if (event.key === 'Escape' ? listOpen.current : event.defaultPrevented) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      swallowEscapeKeyup();
      close();

      return;
    }
    wrapTab(event, panel.current);
  };

  const modifiers = [keyboard && 'zre-sheet--keyboard', size && `zre-sheet--${size}`].filter(Boolean);

  return createPortal(
    <div
      ref={follower}
      className={['zre-sheet', ...modifiers].join(' ')}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDownCapture={(event) => {
        listOpen.current = listOpenAt(event.target);
      }}
      onKeyDown={onKeyDown}>
      {/* The close button in the header is the keyboard's way out; a tap outside is the finger's. */}
      <div
        className="zre-sheet__backdrop"
        aria-hidden="true"
        // The focus stays too: gone to the page, Escape and Tab would no longer be the sheet's.
        onMouseDown={stays ? (event) => event.preventDefault() : undefined}
        onClick={stays ? undefined : close}
      />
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
          <button type="button" className="zre-sheet__close" onClick={close}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        {children}
      </div>
    </div>,
    container,
  );
}
