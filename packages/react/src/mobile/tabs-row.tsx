import type { Command } from '@tiptap/pm/state';

import { deleting } from '../editor/deleted.js';
import { addTab, deleteTab, moveTab } from '../editor/tabs.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

interface TabsRowProps {
  /** The tab can move left, or right, in the row. */
  canMoveLeft: boolean;
  canMoveRight: boolean;
  /** Runs one of the tab's commands, only while the editor takes edits. */
  run: (command: Command) => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A tab's own row, in place of the text row: a new tab after it (in a code
 * group, over an empty code block), moving it left or right, deleting it
 * (the block with it when it is the only one). Each is one transaction.
 */
export function TabsRow({ canMoveLeft, canMoveRight, run, onBack, translate: t }: TabsRowProps) {
  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton label={t('rich-editor.tab-add', 'Add tab')} onPress={() => run(addTab)}>
        <Icon name="add" />
      </DockButton>
      <DockButton
        label={t('rich-editor.tab-move-left', 'Move tab left')}
        disabled={!canMoveLeft}
        onPress={() => run(moveTab(-1))}>
        <Icon name="arrow_back_ios_new" />
      </DockButton>
      <DockButton
        label={t('rich-editor.tab-move-right', 'Move tab right')}
        disabled={!canMoveRight}
        onPress={() => run(moveTab(1))}>
        <Icon name="arrow_forward_ios" />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.tab-delete', 'Delete tab')}
        onPress={() => {
          run(deleting('tab', deleteTab));
          onBack();
        }}>
        <Icon name="delete" />
      </DockButton>
    </>
  );
}
