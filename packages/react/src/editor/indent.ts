import { clampIndent } from '@codertapsu/editor-core';
import type { ChainedCommands } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';

/**
 * Indenting text that is not in a list: editor-core's `indent` attribute on
 * paragraphs and headings, 0 to 8 steps (Yoopta's block depth). A list item
 * indents by nesting instead (sinkListItem), so the text in lists, and in
 * table cells, is left alone here.
 */

/**
 * How far the dock indents: three steps, not editor-core's eight (MAX_INDENT),
 * while older readers are about whose editor draws no indent past three and
 * whose read view stops at three: in a live note a fourth step would send
 * the text back to the margin for them. Text indented further elsewhere keeps
 * its indent, and outdents as usual. Raise it to MAX_INDENT once they are gone.
 */
export const DOCK_MAX_INDENT = 3;

const INDENTED: ReadonlySet<string> = new Set(['paragraph', 'heading']);
/** Containers whose text indents its own way, or not at all. */
const SKIPPED: ReadonlySet<string> = new Set(['listItem', 'taskItem', 'table']);

/** Each paragraph and heading the selection touches, outside lists and tables. */
function indentedBlocks(doc: ProseMirrorNode, from: number, to: number): { node: ProseMirrorNode; pos: number }[] {
  const found: { node: ProseMirrorNode; pos: number }[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (SKIPPED.has(node.type.name)) {
      return false;
    }
    if (INDENTED.has(node.type.name)) {
      found.push({ node, pos });
      return false;
    }

    return true;
  });

  return found;
}

const indentOf = (node: ProseMirrorNode): number => clampIndent(node.attrs['indent']);

/** Whether the selection's text can go one step further in, or back out. */
export function indentState(state: EditorState): { canIndent: boolean; canOutdent: boolean } {
  const blocks = indentedBlocks(state.doc, state.selection.from, state.selection.to);

  return {
    canIndent: blocks.some(({ node }) => indentOf(node) < DOCK_MAX_INDENT),
    canOutdent: blocks.some(({ node }) => indentOf(node) > 0),
  };
}

/** Moves each paragraph and heading in the selection one step in (1, up to DOCK_MAX_INDENT) or out (-1). */
export function changeIndent(chain: ChainedCommands, step: 1 | -1): ChainedCommands {
  return chain.command(({ tr }) => {
    const blocks = indentedBlocks(tr.doc, tr.selection.from, tr.selection.to);
    let changed = false;
    // setNodeMarkup keeps every node's size, so the positions found stay true.
    for (const { node, pos } of blocks) {
      const current = indentOf(node);
      // Past the dock's limit already: left where it is, never pulled back to it.
      const indent = step > 0 ? (current < DOCK_MAX_INDENT ? current + 1 : current) : clampIndent(current - 1);
      if (indent !== current) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent });
        changed = true;
      }
    }

    return changed;
  });
}
