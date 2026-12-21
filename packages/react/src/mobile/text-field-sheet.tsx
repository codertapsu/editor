import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import type { EditorTranslate } from '../rich-editor-i18n.js';

import { composing } from './link-sheet.js';
import { SheetShell } from './sheet-shell.js';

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
 * starts in the field and stays inside (Tab wraps), and Escape closes it
 * (SheetShell).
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

  return (
    <SheetShell title={labels.title} container={container} keyboard onClose={onClose} translate={t}>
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
    </SheetShell>
  );
}
