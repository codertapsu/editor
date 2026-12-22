import type { Fragment, Node as ProseMirrorNode } from '@tiptap/pm/model';

/** Lists, tables and image sliders: blocks go after the whole of one, never into it as an item, a cell or a slide. */
const WHOLE = new Set(['bulletList', 'orderedList', 'taskList', 'table', 'carousel']);

/**
 * Where blocks go from `pos` in a list, a table or an image slider: after
 * the outermost of them, where what holds that takes `content` (a callout,
 * a tab's panel), else further out. Null outside them. For what puts a run
 * of blocks in, in chunks of their own (AI help's Insert below, a
 * template), so none of it is part of the editor's first load.
 */
export function afterWhole(doc: ProseMirrorNode, pos: number, content: Fragment): number | null {
  const $pos = doc.resolve(pos);
  let depth = 0;
  for (let level = 1; level <= $pos.depth && depth === 0; level += 1) {
    if (WHOLE.has($pos.node(level).type.name)) {
      depth = level;
    }
  }
  for (; depth > 0; depth -= 1) {
    const after = $pos.index(depth - 1) + 1;
    if ($pos.node(depth - 1).canReplace(after, after, content)) {
      return $pos.after(depth);
    }
  }

  return null;
}
