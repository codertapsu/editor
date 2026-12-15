import type { ChainedCommands, Editor } from '@tiptap/core';

import type { IconName } from './icon-name.model.js';

/** A block type the selection's blocks can be turned into ("/" and the desktop bubble's Turn into). */
export interface BlockType {
  id: string;
  label: string;
  icon: IconName;
  /** Folded words it is found by besides its label ("h1", "todo"). */
  keywords: readonly string[];
  /** The schema it needs: offered only up to the editor's ceiling. */
  schema: number;
  /** The selection's block is one already. */
  active: (editor: Editor) => boolean;
  /** Turns the selection's blocks into it; where it already is, a list, a quote or a callout goes back to text. */
  run: (chain: ChainedCommands, editor: Editor) => ChainedCommands;
}
