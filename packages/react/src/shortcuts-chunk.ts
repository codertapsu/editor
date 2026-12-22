/**
 * What the shortcuts need once they are opened, and not before: the table
 * of shortcuts with their names (EDITOR_SHORTCUTS), the keyboard's list with
 * its search, the typing tips, and the Vietnamese only these say
 * (shortcuts-vi.ts). A chunk of its own, which useShortcuts loads the first
 * time More or Mod-/ opens them (loadShortcuts), adding the Vietnamese to
 * the editor's words as it comes: the editor's first load keeps only the
 * chords the toolbar's buttons show. The table goes by an export, a value
 * the app takes from the chunk, and not by a call here: this module only
 * re-exports, and the package declares no side effects, so a build may drop
 * its own code (addEditorWords says more).
 */
export { ShortcutsSheet } from './desktop/shortcuts-sheet.js';
export { SHORTCUTS_VI } from './i18n/shortcuts-vi.js';
export { TypingTipsSheet } from './mobile/typing-tips-sheet.js';
