import type { ChainedCommands } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Command, type EditorState, TextSelection } from '@tiptap/pm/state';

import { insertBlock } from './insert-block.js';

/** The collapsible section the selection is in (the nearest), and where it starts. */
export function detailsAt(state: EditorState): { node: ProseMirrorNode; pos: number } | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name === 'details') {
      return { node: $from.node(depth), pos: $from.before(depth) };
    }
  }

  return null;
}

/**
 * A new collapsible section where the caret is, open, the caret in its
 * title: one undo step. As the "+" sheet's and "/"'s other blocks, it takes
 * an empty line's place, else goes after the line: the line stays where it
 * is, not folded into the section (Tiptap's setDetails would).
 */
export function insertDetails(chain: ChainedCommands): ChainedCommands {
  return insertBlock(
    chain,
    {
      type: 'details',
      attrs: { open: true },
      content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [{ type: 'paragraph' }] }],
    },
    // Into the section, its title.
    (tr, pos) => tr.setSelection(TextSelection.create(tr.doc, pos + 2)),
  );
}

/** A new section just after this one, open, the caret in its title: one undo step. */
export const addDetailsBelow: Command = (state, dispatch) => {
  const details = detailsAt(state);
  const { details: type, detailsSummary, detailsContent, paragraph } = state.schema.nodes;
  if (!details || !type || !detailsSummary || !detailsContent || !paragraph) {
    return false;
  }
  if (dispatch) {
    const at = details.pos + details.node.nodeSize;
    const section = type.create({ open: true }, [
      detailsSummary.create(),
      detailsContent.create(null, paragraph.create()),
    ]);
    const tr = state.tr.insert(at, section);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView());
  }

  return true;
};

/**
 * Opens or closes the section at `pos`: its `open` attribute (schema 1),
 * stored and shared, as editor-core keeps it (persist). Closing it takes a
 * selection that ends in its now hidden content to the end of its title, so
 * typing never goes where it cannot be seen.
 *
 * `scroll`: 'always' brings the selection into view (the dock's button, for
 * the section the caret is in); 'moved' only when closing moved it (the
 * section's own toggle, which may be far from the caret: a tap there must not
 * scroll the page back to it).
 */
export function toggleDetailsAt(pos: number, scroll: 'always' | 'moved' = 'always'): Command {
  return (state, dispatch) => {
    const details = state.doc.nodeAt(pos);
    if (details?.type.name !== 'details') {
      return false;
    }
    if (dispatch) {
      const open = Boolean(details.attrs['open']);
      const tr = state.tr.setNodeMarkup(pos, undefined, { ...details.attrs, open: !open });
      const summary = details.firstChild;
      // The content: after the title, up to the section's own end.
      const contentStart = pos + 1 + (summary?.nodeSize ?? 0);
      const contentEnd = pos + details.nodeSize - 1;
      const inContent = (at: number) => at > contentStart && at < contentEnd;
      const moved = open && summary !== null && (inContent(state.selection.from) || inContent(state.selection.to));
      if (moved) {
        tr.setSelection(TextSelection.create(tr.doc, pos + summary.nodeSize));
      }
      dispatch(scroll === 'always' || moved ? tr.scrollIntoView() : tr);
    }

    return true;
  };
}

/** Opens or closes the section the selection is in (toggleDetailsAt): the dock's button. */
export const toggleDetails: Command = (state, dispatch) => {
  const details = detailsAt(state);

  return details ? toggleDetailsAt(details.pos)(state, dispatch) : false;
};

/** Deletes the section, title and content: one undo step. */
export const deleteDetails: Command = (state, dispatch) => {
  const details = detailsAt(state);
  if (!details) {
    return false;
  }
  if (dispatch) {
    dispatch(state.tr.deleteRange(details.pos, details.pos + details.node.nodeSize).scrollIntoView());
  }

  return true;
};
