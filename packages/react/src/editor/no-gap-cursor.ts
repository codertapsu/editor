import type { AnyExtension, Node } from '@tiptap/core';

/**
 * A block whose first child is an isolated title (a step, a tab), where no
 * gap cursor goes. ProseMirror's gap cursor takes the start of such a block
 * for a gap (the title is isolating, so it counts as closed), and an arrow
 * key would stop there, on nothing, before going on into the title; among
 * tabs, whose boxes give way to their titles' row, it would not even show.
 * A view setting for the gap cursor plugin (Tiptap's `allowGapCursor`), not
 * schema: the node's content and attributes are unchanged.
 */
export function withoutGapCursor(extension: AnyExtension): AnyExtension {
  return (extension as Node).extend({ allowGapCursor: false });
}
