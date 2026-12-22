import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet, type EditorView } from '@tiptap/pm/view';

const key = new PluginKey<DecorationSet>('zreFind');

/** Opens the find bar (Find), as in most editors and browsers: More's "Find" shows it with a mouse. */
export const FIND_KEY = 'Mod-f';

/**
 * The matches as the find bar drew them, by the document it drew them for.
 * As CodeHighlight draws its tokens, drawing them dispatches nothing: a
 * transaction, even an empty one, runs every plugin's appendTransaction.
 */
const drawn = new WeakMap<ProseMirrorNode, DecorationSet>();

/** The matches drawn over `state`'s document: as the bar drew them, moved with each change since. */
export const findHighlights = (state: EditorState): DecorationSet =>
  drawn.get(state.doc) ?? key.getState(state) ?? DecorationSet.empty;

/**
 * Draws `highlights` over the document as it is now, in place of the ones
 * drawn before; DecorationSet.empty takes them away. The same state again:
 * the view reads the decorations anew, and nothing is dispatched.
 */
export function drawFindHighlights(view: EditorView, highlights: DecorationSet): void {
  if (view.isDestroyed || findHighlights(view.state) === highlights) {
    return;
  }
  drawn.set(view.state.doc, highlights);
  view.updateState(view.state);
}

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
 * the first load, and the bar is not: a plugin added to a running editor
 * would rebuild every plugin's view, and a live note's would draw the whole
 * shared document again.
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
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, value, previous) =>
            tr.docChanged ? (drawn.get(previous.doc) ?? value).map(tr.mapping, tr.doc) : value,
        },
        props: {
          decorations: findHighlights,
        },
      }),
    ];
  },
});
