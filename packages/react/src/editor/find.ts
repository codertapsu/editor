import { Extension } from '@tiptap/core';

import { drawnLater } from './drawn-later.js';

/** Opens the find bar (Find), as in most editors and browsers: More's "Find" shows it with a mouse. */
export const FIND_KEY = 'Mod-f';

const layer = drawnLater('zreFind');

/** The matches drawn over a state's document: as the bar drew them, moved with each change since. */
export const findHighlights = layer.over;
/** Draws the matches, in place of the ones drawn before (DrawnLater). */
export const drawFindHighlights = layer.draw;

interface FindOptions {
  /** Opens the find bar, or takes focus back to it; read when the key is pressed. False where the surface has none. */
  open: () => boolean;
}

/**
 * Find and replace in the editor (find-bar.tsx). Mod-F opens the find bar:
 * a keymap entry, so the editor's only while its text has focus, and where
 * the surface has no find (`open` says false) the key stays the browser's.
 *
 * The matches are decorations, one class for each match and another for the
 * current one, so nothing is stored. Each change moves them with the text
 * until the bar draws them again (drawFindHighlights). This much is part of
 * the first load, and the bar is not (drawnLater says why).
 */
export const Find = Extension.create<FindOptions>({
  name: 'zreFind',

  addOptions() {
    return { open: () => false };
  },

  addKeyboardShortcuts() {
    return {
      [FIND_KEY]: () => this.options.open(),
    };
  },

  addProseMirrorPlugins() {
    return [layer.plugin()];
  },
});
