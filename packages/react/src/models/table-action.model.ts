import type { ChainedCommands } from '@tiptap/core';

import type { IconName } from './icon-name.model.js';

/**
 * One of a table's actions, as the dock's table rows and the table's sheet
 * both draw it (mobile/table-actions.ts): its name, its state for the cell
 * it acts on, and what it does.
 */
export interface TableAction {
  /** Its name, for screen readers, and the words the sheet shows. */
  label: string;
  /** Its icon; none for an action named in words only. */
  icon?: IconName;
  /** A toggle's state (Header row, No borders, an alignment). */
  pressed?: boolean;
  /** Unavailable for this cell; the reason says why, where there is one to give. */
  disabled?: boolean;
  disabledReason?: string;
  /** What it does: a command on the table (through runOnTable), or the cell colors sheet. */
  run: ((chain: ChainedCommands) => ChainedCommands) | 'cell-colors';
}
