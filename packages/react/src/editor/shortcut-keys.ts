import { Extension } from '@tiptap/core';

/** Opens the list of shortcuts (ShortcutsKey), as in many editors. */
export const SHORTCUTS_KEY = 'Mod-/';

/**
 * The chords of each action, as the keymaps name them ('Mod-b'), the first
 * being the one a tooltip shows. The toolbar's buttons show them from the
 * first load (chordsFor), so they are kept here, apart from the table of
 * shortcuts (EDITOR_SHORTCUTS), which loads with the list of shortcuts and
 * takes each action's chords from here. shortcuts.spec.ts checks every chord
 * against the keymaps, and that the table lists every action here.
 */
export const ACTION_CHORDS: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ['bold', ['Mod-b']],
  ['italic', ['Mod-i']],
  ['underline', ['Mod-u']],
  ['strike', ['Mod-Shift-s']],
  ['code', ['Mod-e']],
  ['highlight', ['Mod-Shift-h']],
  ['line-break', ['Shift-Enter']],
  ['undo', ['Mod-z']],
  ['redo', ['Mod-Shift-z', 'Mod-y']],
  ['paragraph', ['Mod-Alt-0']],
  ['heading-1', ['Mod-Alt-1']],
  ['heading-2', ['Mod-Alt-2']],
  ['heading-3', ['Mod-Alt-3']],
  ['quote', ['Mod-Shift-b']],
  ['code-block', ['Mod-Alt-c']],
  ['align-left', ['Mod-Shift-l']],
  ['align-center', ['Mod-Shift-e']],
  ['align-right', ['Mod-Shift-r']],
  ['align-justify', ['Mod-Shift-j']],
  ['bullet-list', ['Mod-Shift-8']],
  ['numbered-list', ['Mod-Shift-7']],
  ['todo-list', ['Mod-Shift-9']],
  ['indent', ['Tab']],
  ['outdent', ['Shift-Tab']],
  ['move-up', ['Alt-Shift-ArrowUp']],
  ['move-down', ['Alt-Shift-ArrowDown']],
  ['leave-block', ['Mod-Enter']],
  ['link', ['Mod-k']],
  ['next-cell', ['Tab']],
  ['previous-cell', ['Shift-Tab']],
]);

/**
 * The chords that do `action` ('bold'), for the toolbar's button that does
 * it: the first is the one its tooltip shows, and `aria-keyshortcuts` names
 * them all. Undefined where no chord does it.
 */
export function chordsFor(action: string): readonly string[] | undefined {
  return ACTION_CHORDS.get(action);
}

interface ShortcutsKeyOptions {
  /** Opens the list of shortcuts where the surface offers it; read when the key is pressed. False leaves the key alone. */
  open: () => boolean;
}

/** Mod-/ opens the list of shortcuts. Where the surface offers none, the key is left to the browser. */
export const ShortcutsKey = Extension.create<ShortcutsKeyOptions>({
  name: 'zreShortcutsKey',

  addOptions() {
    return { open: () => false };
  },

  addKeyboardShortcuts() {
    return {
      [SHORTCUTS_KEY]: () => this.options.open(),
    };
  },
});
