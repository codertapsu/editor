import { MAX_ALT_LENGTH } from '../editor/media.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { TextFieldSheet } from './text-field-sheet.js';

interface AltTextSheetProps {
  /** The picture's alt text now, or null without one; undefined while the sheet is closed. */
  current: string | null | undefined;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Runs inside the tap, so the editor takes focus back there: the text trimmed, null when empty. */
  onSave: (alt: string | null) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * A picture's description (alt text), for people who cannot see it: a
 * labelled field, capped at MAX_ALT_LENGTH, stored trimmed and as typed,
 * and null when empty (TextFieldSheet).
 */
export function AltTextSheet({ current, container, onSave, onClose, translate: t }: AltTextSheetProps) {
  return (
    <TextFieldSheet
      current={current}
      container={container}
      labels={{
        title: t('rich-editor.media-alt', 'Describe image'),
        field: t('rich-editor.media-alt-field', 'What does the image show?'),
        hint: t('rich-editor.media-alt-hint', "For people who can't see it. Up to {{ count }} characters.", {
          count: MAX_ALT_LENGTH,
        }),
        remove: t('rich-editor.media-alt-remove', 'Remove description'),
        save: t('rich-editor.media-alt-save', 'Save'),
      }}
      maxLength={MAX_ALT_LENGTH}
      onSave={onSave}
      onClose={onClose}
      translate={t}
    />
  );
}
