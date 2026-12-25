import { Extension } from '@tiptap/core';
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';

import { drawnLater } from './drawn-later.js';

/** The commented passages, as what loads with the comments draws them (comment-places). */
export const commentLayer = drawnLater('zreComments');

/** The comment a place in the text belongs to: of several, the one whose passage is the shortest; null for none. */
export function commentAt(state: EditorState, from: number, to = from): string | null {
  const [found] = commentLayer
    .over(state)
    .find(from, to, (spec) => typeof (spec as { comment?: unknown }).comment === 'string')
    // All of it, and the place right after a passage's end is the text after it.
    .filter((each) => each.from <= from && each.to > from && each.to >= to)
    .sort((a, b) => a.to - a.from - (b.to - b.from));

  return found ? (found.spec as { comment: string }).comment : null;
}

interface CommentLayerOptions {
  /** A passage was clicked; read when it is. */
  pressed: (comment: string) => void;
}

/**
 * Commented passages in the editor: marked by decorations, so that nothing of
 * a comment is in the document. A click on one says so, and places the caret
 * as any other.
 */
export const CommentLayer = Extension.create<CommentLayerOptions>({
  name: 'zreComments',

  addOptions() {
    return { pressed: () => undefined };
  },

  addProseMirrorPlugins() {
    const { pressed } = this.options;

    return [
      commentLayer.plugin(),
      new Plugin({
        key: new PluginKey('zreCommentPress'),
        props: {
          handleClick: ({ state }, pos, event) => {
            const comment = event.button === 0 && !event.shiftKey ? commentAt(state, pos) : null;
            if (comment !== null) {
              pressed(comment);
            }

            return false;
          },
        },
      }),
    ];
  },
});
