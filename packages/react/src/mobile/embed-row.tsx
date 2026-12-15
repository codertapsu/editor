import type { EmbedState } from '../models/embed-state.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';
import { MEDIA_ALIGNMENTS } from './media-alignments.js';

interface EmbedRowProps {
  embed: EmbedState;
  /** Where schema 2 may be written: its place. */
  layout: boolean;
  onAttrs: (attrs: Readonly<Record<string, unknown>>) => void;
  onDelete: () => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/** A selected embed's own row, in place of the text row: deleting it first, then where its card sits (schema 2). */
export function EmbedRow({ embed, layout, onAttrs, onDelete, onBack, translate: t }: EmbedRowProps) {
  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton
        label={t('rich-editor.embed-delete', 'Delete embed')}
        text={t('rich-editor.delete-short', 'Delete')}
        onPress={onDelete}>
        <Icon name="delete" />
      </DockButton>
      {layout && (
        <>
          <span className="zre-dock__divider" aria-hidden="true" />
          {MEDIA_ALIGNMENTS.map(({ value, icon, key, label }) => (
            <DockButton
              key={value}
              label={t(key, label)}
              pressed={(embed.align ?? 'left') === value}
              onPress={() => onAttrs({ align: value === 'left' ? null : value })}>
              <Icon name={icon} />
            </DockButton>
          ))}
        </>
      )}
    </>
  );
}
