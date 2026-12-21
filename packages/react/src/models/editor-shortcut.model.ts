import type { ShortcutGroup } from './shortcut-group.model.js';
import type { ShortcutMakes } from './shortcut-makes.model.js';

/**
 * One of the editor's shortcuts (EDITOR_SHORTCUTS): a chord of keys, or text
 * typed as it is written, which then turns into what it stands for.
 */
export interface EditorShortcut {
  /**
   * What it does, the same for every shortcut that does it ('bold', by keys
   * and typed) and for the toolbar's button that does it, which shows the
   * chord in its tooltip (chordsFor).
   */
  action: string;
  /**
   * A chord as the keymaps name it ('Mod-b', 'Alt-Shift-ArrowUp'), then any
   * other chord that does the same ('Mod-y' after 'Mod-Shift-z'). Typed: the
   * text to type, "…" standing for the words a mark goes around ('**…**'),
   * a space at the end for the space that sets it off ('# ').
   */
  keys: readonly string[];
  /** Its name: a key of the catalogs, and its English. */
  label: readonly [key: string, english: string];
  group: ShortcutGroup;
  /** It works with no physical keyboard: a typed shortcut does, a phone's keyboard types it; a chord does not. */
  typed: boolean;
  makes?: ShortcutMakes;
}
