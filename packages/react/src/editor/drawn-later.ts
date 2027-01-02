import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet, type EditorView } from '@tiptap/pm/view';

import { redraw } from './redraw.js';

/** Decorations over an editor's text which something that loads later draws: the find bar's matches, the commented passages. */
export interface DrawnLater {
  /** For the editor's extensions: in the first load, with nothing to draw yet. */
  plugin: () => Plugin<DecorationSet>;
  /** What is drawn over `state`'s document: as it was drawn last, moved with each change since. */
  over: (state: EditorState) => DecorationSet;
  /**
   * Draws `set` over the document as it is now, in place of what was drawn
   * before; DecorationSet.empty takes that away. The same state again: the
   * view reads the decorations anew, and nothing is dispatched.
   */
  draw: (view: EditorView, set: DecorationSet) => void;
}

/**
 * Makes such a layer. Its plugin is part of the first load and what draws is
 * not: a plugin added to a running editor would rebuild every plugin's view,
 * and a live note's would draw the whole shared document again.
 */
export function drawnLater(name: string): DrawnLater {
  const key = new PluginKey<DecorationSet>(name);
  // By the document it was drawn for. As CodeHighlight draws its tokens, drawing dispatches nothing: a transaction, even
  // an empty one, runs every plugin's appendTransaction.
  const drawn = new WeakMap<ProseMirrorNode, DecorationSet>();
  const over = (state: EditorState): DecorationSet =>
    drawn.get(state.doc) ?? key.getState(state) ?? DecorationSet.empty;

  return {
    over,
    draw: (view, set) => {
      if (!view.isDestroyed && over(view.state) !== set) {
        drawn.set(view.state.doc, set);
        redraw(view);
      }
    },
    plugin: () =>
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, value, previous) =>
            tr.docChanged ? (drawn.get(previous.doc) ?? value).map(tr.mapping, tr.doc) : value,
        },
        props: { decorations: over },
      }),
  };
}
