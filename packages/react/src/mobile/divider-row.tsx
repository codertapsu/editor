import type { DividerState } from '../models/divider-state.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

/** The lines a divider may have (schema 2), as the row offers them: solid stores none. */
const LINES = [
  { line: 'solid', key: 'rich-editor.divider-solid', label: 'Solid line', short: 'Solid' },
  { line: 'dashed', key: 'rich-editor.divider-dashed', label: 'Dashed line', short: 'Dashed' },
  { line: 'dotted', key: 'rich-editor.divider-dotted', label: 'Dotted line', short: 'Dotted' },
  { line: 'gradient', key: 'rich-editor.divider-gradient', label: 'Fading line', short: 'Fading' },
] as const;

interface DividerRowProps {
  divider: DividerState;
  /** A note's, where schema 2 may be written: its line and its color. */
  layout: boolean;
  onAttrs: (attrs: Readonly<Record<string, unknown>>) => void;
  /** Opens the color sheet for its line. */
  onColor: () => void;
  onDelete: () => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A selected divider's own row, in place of the text row: deleting it
 * first; then, in a note from schema 2 (`layout`), its line (solid, dashed,
 * dotted, fading; the current one pressed) and its color (a sheet).
 */
export function DividerRow({ divider, layout, onAttrs, onColor, onDelete, onBack, translate: t }: DividerRowProps) {
  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton
        label={t('rich-editor.divider-delete', 'Delete divider')}
        text={t('rich-editor.delete-short', 'Delete')}
        onPress={onDelete}>
        <Icon name="delete" />
      </DockButton>
      {layout && (
        <>
          <span className="zre-dock__divider" aria-hidden="true" />
          {LINES.map(({ line, key, label, short }) => (
            <DockButton
              key={line}
              label={t(key, label)}
              text={t(`${key}-short`, short)}
              pressed={(divider.variant ?? 'solid') === line}
              onPress={() => onAttrs({ variant: line === 'solid' ? null : line })}
            />
          ))}
          <DockButton
            label={t('rich-editor.divider-color', 'Line color')}
            active={Boolean(divider.color)}
            onPress={onColor}>
            <Icon name="palette" />
          </DockButton>
        </>
      )}
    </>
  );
}
