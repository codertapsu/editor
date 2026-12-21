/**
 * Where the list of shortcuts puts one (SHORTCUT_GROUPS): what it works on.
 * The text's marks, undo and redo; what a line or block becomes; lists;
 * moving blocks and the caret; links; tables.
 */
export type ShortcutGroup = 'text' | 'blocks' | 'lists' | 'moving' | 'links' | 'tables';
