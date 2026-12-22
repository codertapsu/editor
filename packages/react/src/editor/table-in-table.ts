import type { Fragment, Node as ProseMirrorNode } from '@tiptap/pm/model';

/** Whether a node is a table, as the editor's tables name their parts. */
const isTable = (node: ProseMirrorNode): boolean => node.type.spec['tableRole'] === 'table';

/**
 * Whether `content` would put a table in a table's cell at `at`: it holds a
 * table, and `at` is in one. The editor never makes one there (Insert offers
 * none): on a phone a table in a table is all but impossible to edit. For
 * what puts Markdown in, in chunks of their own (Markdown's actions, AI
 * help), so none of it is part of the editor's first load.
 */
export function tableInTable(doc: ProseMirrorNode, at: number, content: Fragment): boolean {
  let table = false;
  content.descendants((node) => {
    table ||= isTable(node);

    return !table;
  });
  const $at = doc.resolve(at);
  for (let depth = $at.depth; table && depth > 0; depth -= 1) {
    if (isTable($at.node(depth))) {
      return true;
    }
  }

  return false;
}
