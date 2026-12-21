/**
 * What the shortcuts need once they are opened, and not before: the table
 * of shortcuts with their names (EDITOR_SHORTCUTS), the keyboard's list with
 * its search, and the typing tips. A chunk of its own, which useShortcuts
 * loads the first time More or Mod-/ opens them (loadShortcuts): the
 * editor's first load keeps only the chords the toolbar's buttons show.
 */
export { ShortcutsSheet } from './desktop/shortcuts-sheet.js';
export { TypingTipsSheet } from './mobile/typing-tips-sheet.js';
