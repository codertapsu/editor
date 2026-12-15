import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { EditorTranslate } from '../rich-editor-i18n.js';

import { swallowEscapeKeyup, wrapTab } from './insert-sheet.js';
import { followVisibleViewport } from './keyboard.js';
import { composing } from './link-sheet.js';

interface TextFieldSheetProps {
  /** The text now, or null without one; undefined while the sheet is closed. */
  current: string | null | undefined;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** The sheet's words: its title, the field's label, the hint under it, removing and saving. */
  labels: { title: string; field: string; hint: string; remove: string; save: string };
  maxLength: number;
  /** Runs inside the tap, so the editor takes focus back there: the text trimmed, null when empty. */
  onSave: (value: string | null) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * One line of text to write for something in the editor (a picture's
 * description, a table of contents' title): a labelled field, capped at
 * `maxLength`, saved trimmed, and null when empty. Every reader escapes it.
 * A modal dialog that rides the keyboard, as the link sheet does: focus
 * starts in the field and stays inside (Tab wraps), and Escape closes it.
 */
export function TextFieldSheet({
  current,
  container,
  labels,
  maxLength,
  onSave,
  onClose,
  translate: t,
}: TextFieldSheetProps) {
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const ids = useId();
  const open = current !== undefined;

  useEffect(() => {
    if (!open) {
      return;
    }
    setValue(current ?? '');
    field.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening: what is typed afterwards is the sheet's own
  }, [open]);

  if (!open) {
    return null;
  }

  const save = (event: FormEvent) => {
    event.preventDefault();
    onSave(value.trim() || null);
  };
  // The Enter that commits a keyboard's word must not save the field before the word is in it.
  const onFieldKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Enter' && composing(event)) {
      event.preventDefault();
    }
  };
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
  const title = labels.title;

  return createPortal(
    <div
      ref={followVisibleViewport}
      className="zre-sheet zre-sheet--keyboard"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={onKeyDown}>
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={onClose} />
      <div ref={panel} className="zre-sheet__panel">
        <div className="zre-sheet__header">
          <strong className="zre-sheet__title">{title}</strong>
          <button type="button" className="zre-sheet__close" onClick={onClose}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        <form className="zre-link-sheet" noValidate onSubmit={save}>
          <label className="zre-link-sheet__field" htmlFor={`${ids}-field`}>
            {labels.field}
          </label>
          <input
            ref={field}
            id={`${ids}-field`}
            className="zre-link-sheet__input"
            type="text"
            maxLength={maxLength}
            enterKeyHint="done"
            value={value}
            aria-describedby={`${ids}-hint`}
            onKeyDown={onFieldKeyDown}
            onChange={(event) => setValue(event.target.value)}
          />
          <p id={`${ids}-hint`} className="zre-text-sheet__hint">
            {labels.hint}
          </p>
          <div className="zre-link-sheet__actions">
            {current && (
              <button type="button" className="zre-link-sheet__remove" onClick={() => onSave(null)}>
                {labels.remove}
              </button>
            )}
            <button type="submit" className="zre-link-sheet__apply">
              {labels.save}
            </button>
          </div>
        </form>
      </div>
    </div>,
    container,
  );
}
