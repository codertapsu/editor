import type { Command } from '@tiptap/pm/state';

import { deleting } from '../editor/deleted.js';
import { addStepBelow, deleteStep, moveStep } from '../editor/steps.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

interface StepsRowProps {
  /** The step can move up, or down, among its steps. */
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Runs one of the step's commands, only while the editor takes edits. */
  run: (command: Command) => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A step's own row, in place of the text row: a new step below it, moving
 * it up or down, deleting it (the steps with it when it is the only one).
 * Each is one transaction.
 */
export function StepsRow({ canMoveUp, canMoveDown, run, onBack, translate: t }: StepsRowProps) {
  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton label={t('rich-editor.step-add-below', 'Add step below')} onPress={() => run(addStepBelow)}>
        <Icon name="add_row_below" />
      </DockButton>
      <DockButton
        label={t('rich-editor.step-move-up', 'Move step up')}
        disabled={!canMoveUp}
        onPress={() => run(moveStep(-1))}>
        <Icon name="arrow_upward" />
      </DockButton>
      <DockButton
        label={t('rich-editor.step-move-down', 'Move step down')}
        disabled={!canMoveDown}
        onPress={() => run(moveStep(1))}>
        <Icon name="arrow_downward" />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.step-delete', 'Delete step')}
        onPress={() => {
          run(deleting('step', deleteStep));
          onBack();
        }}>
        <Icon name="delete" />
      </DockButton>
    </>
  );
}
