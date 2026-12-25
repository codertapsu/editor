import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type RefObject, useId, useState } from 'react';

import { TEMPLATE_NAME_LIMIT } from '../editor/own-template.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { composing } from './link-sheet.js';

interface TemplateNameFormProps {
  /** The name to start from. */
  name: string;
  /** A line under the field. */
  hint?: string;
  /** The field, for the sheet to put focus in. */
  field: RefObject<HTMLInputElement | null>;
  /** A request under way: Save waits. */
  busy?: boolean;
  /** Runs inside the tap: the name trimmed, never blank. */
  onSave: (name: string) => void;
  /** A step back without saving; none where the sheet's own Close does it. */
  onCancel?: () => void;
  translate: EditorTranslate;
}

/** A template's name, to give it or to change it: Save takes no blank one. */
export function TemplateNameForm({
  name,
  hint,
  field,
  busy = false,
  onSave,
  onCancel,
  translate: t,
}: TemplateNameFormProps) {
  const [value, setValue] = useState(name);
  const ids = useId();
  const blank = value.trim() === '';

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (blank) {
      field.current?.focus();
    } else if (!busy) {
      onSave(value.trim());
    }
  };
  // The Enter that commits a keyboard's word must not save the field before the word is in it.
  const onFieldKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Enter' && composing(event)) {
      event.preventDefault();
    }
  };

  return (
    <form className="zre-link-sheet" noValidate onSubmit={save}>
      <label className="zre-link-sheet__field" htmlFor={`${ids}-name`}>
        {t('rich-editor.template-name', "The template's name")}
      </label>
      <input
        ref={field}
        id={`${ids}-name`}
        className="zre-link-sheet__input"
        type="text"
        maxLength={TEMPLATE_NAME_LIMIT}
        enterKeyHint="done"
        value={value}
        aria-describedby={hint ? `${ids}-hint` : undefined}
        onKeyDown={onFieldKeyDown}
        onChange={(event) => setValue(event.target.value)}
      />
      {hint && (
        <p id={`${ids}-hint`} className="zre-text-sheet__hint">
          {hint}
        </p>
      )}
      <div className="zre-link-sheet__actions">
        {onCancel && (
          <button type="button" className="zre-link-sheet__remove" onClick={onCancel}>
            {t('rich-editor.template-cancel', 'Cancel')}
          </button>
        )}
        <button type="submit" className="zre-link-sheet__apply" aria-disabled={blank || busy || undefined}>
          {t('rich-editor.media-alt-save', 'Save')}
        </button>
      </div>
    </form>
  );
}
