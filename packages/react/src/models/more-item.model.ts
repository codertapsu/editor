import type { IconName } from './icon-name.model.js';

/**
 * An entry of the "⋯" sheet (More options): a tool for the whole text rather
 * than for the selection, such as finding words or the outline. It runs
 * inside the tap that chose it, once the sheet has closed, so it may open
 * the next sheet or give the editor focus back (on iOS, only within a tap).
 */
export interface MoreItem {
  /** Unique among the entries: the list's key, and `data-item` on its button. */
  id: string;
  label: string;
  icon: IconName;
  /** The chord that does the same from the text, shown at the entry's end (Mod-/ for the shortcuts). */
  keys?: string;
  run: () => void;
}
