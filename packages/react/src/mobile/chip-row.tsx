import type { Editor } from '@tiptap/react';
import { type ComponentType, useEffect } from 'react';

import { opensChip } from '../editor/chip-view.js';
import { type ChipAtCaret, chipStillThere } from '../editor/references.js';
import type { IconName } from '../models/icon-name.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';
import { prepareChipFlows } from '../use-references.js';

import { DockButton, Icon } from './dock-button.js';

/** What the dock does with the chip the caret is after: each runs inside the tap. */
export interface ChipActions {
  /** Its words as the chip shows them: a task's title as resolve says it now, a day as it reads today. */
  text: (chip: ChipAtCaret) => string;
  /** Its icon in the dock: the chip's own, "@" for a person. */
  icon: (chip: ChipAtCaret) => IconName;
  /** Opens what it points at, where the host opens it; null where the host has no way to (no openReference). */
  open: ((chip: ChipAtCaret) => void) | null;
  /** Whether it can be changed here: a day always, a task or a note with its provider, a person with people to pick. */
  canChange: (chip: ChipAtCaret) => boolean;
  /** The same search that made it (a day: the date picker), whose choice takes its place. */
  change: (chip: ChipAtCaret) => void;
  /** The row, once its code is in (`row`); null until then. */
  Row: ComponentType<ChipRowProps> | null;
  /**
   * Loads the row's code, a chunk of its own, the same function on each
   * render. `failed`: the row was asked for, and one that cannot load says
   * so in the notice, then calls it; null while the row is only likely (its
   * chip's button shows).
   */
  row: (failed: (() => void) | null) => void;
}

export interface ChipRowProps {
  editor: Editor;
  chip: ChipAtCaret;
  actions: ChipActions;
  onBack: () => void;
  translate: EditorTranslate;
}

/** Takes out the chip the caret is after, if it is still `chip`, and one of the spaces around it. */
function removeChip(editor: Editor, chip: ChipAtCaret): void {
  const node = chipStillThere(editor, chip);
  if (!node) {
    return;
  }
  const { doc } = editor.state;
  const from = chip.pos;
  const end = from + node.nodeSize;
  // Between two spaces, one of them goes with it.
  const before = doc.resolve(from).parentOffset > 0 ? doc.textBetween(from - 1, from, '\n', '\ufffc') : '';
  const after = doc.resolve(end).nodeAfter;
  const to = (before === '' || /\s/u.test(before)) && after?.isText && after.text?.startsWith(' ') ? end + 1 : end;
  editor.chain().focus().deleteRange({ from, to }).run();
}

/**
 * The row of the chip the caret is after (a tap or a click on one puts the
 * caret there): Open what it points at, Change it, Remove it. A day has no
 * Open of its own: what opening a day would do is changing it, which Change
 * does; nor has a chip the host may not be asked to open (opensChip). Each acts on the chip as it is when pressed. A chunk of its own
 * (ChipActions' `row`), which holds Remove too: once the row shows, Remove
 * needs nothing more. What Change opens starts loading as the row comes up,
 * so the press finds it there.
 */
export function ChipRow({ editor, chip, actions, onBack, translate: t }: ChipRowProps) {
  const { open } = actions;
  const changes = actions.canChange(chip);

  useEffect(() => {
    if (changes) {
      prepareChipFlows();
    }
  }, [changes]);

  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      {open && opensChip(chip) && (
        <DockButton
          label={t('rich-editor.chip-open', 'Open')}
          text={t('rich-editor.chip-open', 'Open')}
          onPress={() => open(chip)}>
          <Icon name="open_in_new" />
        </DockButton>
      )}
      {changes && (
        <DockButton
          label={t('rich-editor.chip-change', 'Change')}
          text={t('rich-editor.chip-change', 'Change')}
          onPress={() => actions.change(chip)}>
          <Icon name="swap_horiz" />
        </DockButton>
      )}
      <DockButton
        label={t('rich-editor.chip-remove', 'Remove')}
        text={t('rich-editor.chip-remove', 'Remove')}
        onPress={() => {
          removeChip(editor, chip);
          onBack();
        }}>
        <Icon name="delete" />
      </DockButton>
    </>
  );
}
