import type { ChainedCommands } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { liftTarget } from '@tiptap/pm/transform';

import { insertBlock } from './insert-block.js';

/**
 * A callout (info) where the caret is, the caret in its line: one undo
 * step. As the "+" sheet's and "/"'s other blocks, it takes an empty line's
 * place, else goes after the line.
 */
export function insertCallout(chain: ChainedCommands): ChainedCommands {
  return insertBlock(
    chain,
    { type: 'callout', attrs: { variant: 'info' }, content: [{ type: 'paragraph' }] },
    // Into the callout, its line.
    (tr, pos) => tr.setSelection(TextSelection.create(tr.doc, pos + 2)),
  );
}

/**
 * Takes away the whole callout around the caret, its content kept where it
 * was. Tiptap's lift('callout') lifts only the caret's own block, so a
 * callout of several lines would split in two around it.
 */
export function removeCallout(chain: ChainedCommands): ChainedCommands {
  return chain.command(({ tr }) => {
    const { $from } = tr.selection;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.node(depth).type.name !== 'callout') {
        continue;
      }
      const range = tr.doc.resolve($from.start(depth)).blockRange(tr.doc.resolve($from.end(depth)));
      const target = range ? liftTarget(range) : null;
      if (!range || target === null || target === undefined) {
        return false;
      }
      tr.lift(range, target);

      return true;
    }

    return false;
  });
}
