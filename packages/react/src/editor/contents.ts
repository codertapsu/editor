import { chipAsText, tocDepth } from '@codertapsu/editor-core';
import type { ChainedCommands } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Command, type EditorState, NodeSelection } from '@tiptap/pm/state';

import { insertBlock } from './insert-block.js';
import { caretAfter } from './leave-block.js';

/** A table of contents' title, at most: as editor-core keeps it. */
export const MAX_CONTENTS_TITLE = 120;

/** The table of contents selected (a tap or a click on it), and where it starts. */
export function contentsAt(state: EditorState): { node: ProseMirrorNode; pos: number } | null {
  const { selection } = state;

  return selection instanceof NodeSelection && selection.node.type.name === 'tableOfContents'
    ? { node: selection.node, pos: selection.from }
    : null;
}

/** The selected table of contents' settings, as the dock shows them; null when none is selected. */
export function contentsState(
  state: EditorState,
): { title: string | null; depth: 1 | 2 | 3; numbered: boolean; collapsible: boolean } | null {
  const at = contentsAt(state);
  if (!at) {
    return null;
  }
  const { title, depth, numbered, collapsible } = at.node.attrs;

  return {
    title: typeof title === 'string' && title.trim() ? title : null,
    depth: tocDepth(depth),
    numbered: numbered === true,
    collapsible: collapsible === true,
  };
}

/**
 * A table of contents where the caret is, the caret then on a line of its
 * own after it: one undo step. As the "+" sheet's and "/"'s other blocks, it
 * takes an empty line's place, else goes after the line.
 */
export function insertContents(chain: ChainedCommands): ChainedCommands {
  return insertBlock(chain, { type: 'tableOfContents' }, (tr, pos) => {
    caretAfter(tr, pos);
  });
}

/**
 * Changes the selected table of contents' settings (title, depth, numbered,
 * collapsible): one undo step, the contents still selected so its row stays.
 */
export function setContentsAttrs(
  attrs: Partial<{ title: string | null; depth: 1 | 2 | 3; numbered: true | null; collapsible: true | null }>,
): Command {
  return (state, dispatch) => {
    const at = contentsAt(state);
    if (!at) {
      return false;
    }
    if (dispatch) {
      const tr = state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, ...attrs });
      dispatch(tr.setSelection(NodeSelection.create(tr.doc, at.pos)));
    }

    return true;
  };
}

/** Deletes the selected table of contents: one undo step. */
export const deleteContents: Command = (state, dispatch) => {
  if (!contentsAt(state)) {
    return false;
  }
  dispatch?.(state.tr.deleteSelection().scrollIntoView());

  return true;
};

/**
 * A heading's text as a table of contents lists it, as the read view's does:
 * a chip as editor-core's chipAsText says it, a line break as a space.
 */
function inlineText(node: ProseMirrorNode): string {
  let text = '';
  node.forEach((child) => {
    if (child.isText) {
      text += child.text ?? '';
    } else if (child.type.name === 'mention') {
      text += chipAsText(child.attrs);
    } else if (child.type.name === 'hardBreak') {
      text += ' ';
    } else {
      text += inlineText(child);
    }
  });

  return text;
}

/**
 * Every heading of the document in order, as a table of contents lists them
 * (the same as the read view's, renderer-side): its level, its text, and
 * where it starts.
 */
export function documentHeadings(doc: ProseMirrorNode): { level: number; text: string; pos: number }[] {
  const headings: { level: number; text: string; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = Math.min(3, Math.max(1, Number(node.attrs['level']) || 1));
      headings.push({ level, text: inlineText(node).trim(), pos });

      return false;
    }

    // Into blocks, never into a textblock's inline content.
    return !node.isTextblock;
  });

  return headings;
}

/**
 * Where the caret goes for the heading at `index` of documentHeadings: its
 * start, or, inside a closed section, the end of that section's title (the
 * outermost closed one). A section is never opened for it: that would be
 * written, and shared. Null when there is no such heading.
 */
export function headingTarget(doc: ProseMirrorNode, index: number): number | null {
  const heading = documentHeadings(doc)[index];
  if (!heading) {
    return null;
  }
  const $heading = doc.resolve(heading.pos);
  for (let depth = 1; depth <= $heading.depth; depth += 1) {
    const node = $heading.node(depth);
    if (node.type.name === 'details' && node.attrs['open'] !== true) {
      const summary = node.firstChild;
      const start = $heading.before(depth);

      return summary ? start + 1 + summary.nodeSize - 1 : start + 1;
    }
  }

  return heading.pos + 1;
}
