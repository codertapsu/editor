import type { EditorState } from '@tiptap/pm/state';

/**
 * Whether a chip may take the place of `from`–`to` (a trigger and what was
 * typed after it, or a pasted link): one text block whose content takes
 * editor-core's mention there. Not in code, nor in a section's or a tab's
 * title, which take text alone: a chip put there anyway would make
 * ProseMirror reshape the blocks around it to fit it in.
 */
export function chipFits(state: EditorState, from: number, to: number): boolean {
  const mention = state.schema.nodes['mention'];
  const $from = state.doc.resolve(from);
  const $to = state.doc.resolve(to);

  return (
    mention !== undefined &&
    $from.sameParent($to) &&
    $from.parent.canReplaceWith($from.index(), $to.indexAfter(), mention)
  );
}
