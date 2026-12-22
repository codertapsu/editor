import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';

/** A to-do item in the document: the position just before it, and the item. */
export interface TodoAt {
  pos: number;
  node: ProseMirrorNode;
}

/**
 * The to-do item the selection lies within, the innermost where items nest:
 * the one the caret is in, or the one around both ends of a selection. Null
 * out of a to-do, and for a selection across two items of a list. The one
 * part of a to-do action in the first load, for its buttons to know where
 * they show; all the rest is its chunk's (editor/todo-actions.ts).
 */
export function todoAt(state: EditorState): TodoAt | null {
  const { $from, $to } = state.selection;
  for (let depth = $from.sharedDepth($to.pos); depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === 'taskItem') {
      return { pos: $from.before(depth), node };
    }
  }

  return null;
}
