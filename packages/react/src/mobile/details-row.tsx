import type { Command } from '@tiptap/pm/state';

import { deleting } from '../editor/deleted.js';
import { addDetailsBelow, deleteDetails, toggleDetails } from '../editor/details.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

interface DetailsRowProps {
  /** The section shows its content. */
  open: boolean;
  /** Runs one of the section's commands, only while the editor takes edits. */
  run: (command: Command) => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A collapsible section's own row, in place of the text row: a new section
 * below it, its content shown or hidden (pressed while shown), and deleting
 * it. Each is one transaction.
 */
export function DetailsRow({ open, run, onBack, translate: t }: DetailsRowProps) {
  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton label={t('rich-editor.details-add-below', 'Add section below')} onPress={() => run(addDetailsBelow)}>
        <Icon name="add_row_below" />
      </DockButton>
      <DockButton
        label={t('rich-editor.details-show-content', 'Show content')}
        pressed={open}
        onPress={() => run(toggleDetails)}>
        <Icon name={open ? 'unfold_less' : 'unfold_more'} />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.details-delete', 'Delete section')}
        onPress={() => {
          run(deleting('details', deleteDetails));
          onBack();
        }}>
        <Icon name="delete" />
      </DockButton>
    </>
  );
}
