import type { Editor, EditorEvents } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Mapping } from '@tiptap/pm/transform';

/** The changes an editor applied since tracking started, until it stops. */
export interface TrackedChanges {
  /** Maps a position from when tracking started to the document now. */
  moves: Mapping;
  stop(): void;
}

/**
 * Follows every change the editor applies from now on, typed or a
 * collaborator's (Tiptap's appended transactions too), so a position taken
 * before an await (an upload, Prettier loading) can be found again after
 * it: `moves.mapResult(pos)`. Stop it once the position is used.
 */
export function trackChanges(editor: Editor): TrackedChanges {
  const moves = new Mapping();
  const track = ({ transaction, appendedTransactions }: EditorEvents['transaction']) => {
    for (const tr of [transaction, ...appendedTransactions]) {
      moves.appendMapping(tr.mapping);
    }
  };
  editor.on('transaction', track);

  return { moves, stop: () => editor.off('transaction', track) };
}

/**
 * Where a block is now, after an await: where its tracked position maps to,
 * if the block there still matches; else the one block in the document that
 * matches. y-tiptap writes a collaborator's change to a top-level block by
 * replacing all of it, so a block inside (in a table cell, a list item, a
 * callout) maps as deleted though it is untouched. Null when no block
 * matches, or several do and it cannot be told which.
 */
export function findAgain(
  doc: ProseMirrorNode,
  changes: Pick<TrackedChanges, 'moves'>,
  pos: number,
  matches: (node: ProseMirrorNode) => boolean,
): number | null {
  const mapped = changes.moves.mapResult(pos);
  const there = mapped.deleted ? null : doc.nodeAt(mapped.pos);
  if (there && matches(there)) {
    return mapped.pos;
  }
  let found: number | null = null;
  let count = 0;
  doc.descendants((node, at) => {
    if (count > 1) {
      return false;
    }
    if (matches(node)) {
      count += 1;
      found = at;
    }

    return true;
  });

  return count === 1 ? found : null;
}
