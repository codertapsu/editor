import { type CSSProperties, type RefObject, useEffect } from 'react';
import { createPortal } from 'react-dom';

import type { DeletedBlock } from '../models/deleted-block.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { keepFocus } from './dock-button.js';
import { followKeyboard } from './keyboard.js';
import { useFollower } from './use-follower.js';

/** The notice of a delete from the controls ("Đã xóa bảng."): it names what the delete took. */
export function deletedWords(what: DeletedBlock, t: EditorTranslate): string {
  switch (what) {
    case 'image':
      return t('rich-editor.deleted-image', 'Image deleted.');
    case 'video':
      return t('rich-editor.deleted-video', 'Video deleted.');
    case 'file':
      return t('rich-editor.deleted-file', 'File deleted.');
    case 'embed':
      return t('rich-editor.deleted-embed', 'Embed deleted.');
    case 'divider':
      return t('rich-editor.deleted-divider', 'Divider deleted.');
    case 'details':
      return t('rich-editor.deleted-details', 'Section deleted.');
    case 'contents':
      return t('rich-editor.deleted-contents', 'Contents deleted.');
    case 'carousel':
      return t('rich-editor.deleted-carousel', 'Image slider deleted.');
    case 'picture':
      return t('rich-editor.deleted-picture', 'Picture deleted.');
    case 'slide':
      return t('rich-editor.deleted-slide', 'Slide deleted.');
    case 'tab':
      return t('rich-editor.deleted-tab', 'Tab deleted.');
    case 'step':
      return t('rich-editor.deleted-step', 'Step deleted.');
    case 'table':
      return t('rich-editor.deleted-table', 'Table deleted.');
    case 'row':
      return t('rich-editor.deleted-row', 'Row deleted.');
    case 'column':
      return t('rich-editor.deleted-column', 'Column deleted.');
    case 'block':
      return t('rich-editor.deleted-block', 'Block deleted.');
  }
}

interface UndoButtonProps {
  label: string;
  onUndo: () => void;
  /** Whether it has focus is read through this, so the notice never times out from under it. */
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** Told when it takes focus and when it loses it, going with it included (a stable function). */
  onFocusChange?: (focused: boolean) => void;
}

/**
 * "Hoàn tác" beside the notice of a delete, or another notice's button
 * (NoticeAction), and never part of the notice: a screen reader hears
 * "Đã xóa bảng." alone. Showing, it takes no focus, and a press moves none
 * (keepFocus): the keyboard stays as it was. A 44 px target.
 */
export function UndoButton({ label, onUndo, buttonRef, onFocusChange }: UndoButtonProps) {
  // Gone with the offer while it had focus: no blur says so.
  useEffect(() => () => onFocusChange?.(false), [onFocusChange]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className="zre-undo"
      {...keepFocus}
      onFocus={() => onFocusChange?.(true)}
      onBlur={() => onFocusChange?.(false)}
      onClick={onUndo}>
      {label}
    </button>
  );
}

/**
 * On a phone, a notice with a button (a delete's Undo, or another action) at
 * the bottom of the screen, where the thumb is, while the notice under the
 * editor may be a long note away: just above the dock (`dockCover`, its
 * height) and lifted with the keyboard as the dock is; with no dock (0),
 * above what the page keeps at the bottom of the screen (the host's
 * --ze-page-inset-bottom).
 *
 * The twin of the notice's row under the editor, for the eye and the thumb:
 * hidden from a screen reader, which hears the row, and out of the tab
 * order, which reaches the row's button right after the editor. A tap moves
 * no focus, as one on the row's button does not.
 */
export function UndoBar({
  text,
  dockCover,
  label,
  onUndo,
}: {
  text: string;
  dockCover: number;
  label: string;
  onUndo: () => void;
}) {
  const follower = useFollower(followKeyboard);

  return createPortal(
    <div
      ref={follower}
      className="zre-undo-bar"
      aria-hidden="true"
      data-dock={dockCover > 0 || undefined}
      style={{ '--zre-dock-cover': `${dockCover}px` } as CSSProperties}>
      <span className="zre-undo-bar__text">{text}</span>
      <button type="button" className="zre-undo" tabIndex={-1} {...keepFocus} onClick={onUndo}>
        {label}
      </button>
    </div>,
    document.body,
  );
}
