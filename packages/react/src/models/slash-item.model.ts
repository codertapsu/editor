import type { IconName } from './icon-name.model.js';
import type { SlashAction } from './slash-action.model.js';

/** One choice in the "/" menu: a block to turn the current one into, or one to insert. */
export interface SlashItem {
  id: string;
  label: string;
  icon: IconName;
  /** Folded words it is found by besides its label: English names and shorthand ("h1", "todo"). */
  keywords: readonly string[];
  /** The schema what it makes needs: offered only up to the editor's ceiling. */
  schema: number;
  action: SlashAction;
}
