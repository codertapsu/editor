import type { ChainedCommands, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode, NodeType, ResolvedPos } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

import { SAFE_INSERT } from './safe-insert.js';

/**
 * Where the first node of `type` written by `tr`'s steps from `fromStep` on
 * starts, in `tr.doc`: -1 when they wrote none.
 */
function landedAt(tr: Transaction, fromStep: number, type: string): number {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (let index = fromStep; index < tr.steps.length; index += 1) {
    const later = tr.mapping.slice(index + 1);
    tr.mapping.maps[index]?.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      from = Math.min(from, later.map(newStart, -1));
      to = Math.max(to, later.map(newEnd, 1));
    });
  }
  let found = -1;
  if (from <= to) {
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (found < 0 && node.type.name === type) {
        found = pos;
      }
      return found < 0;
    });
  }

  return found;
}

/** How deep the outermost node of `name` around `$pos` is; 0 outside any. */
function outermost($pos: ResolvedPos, name: string): number {
  for (let depth = 1; depth <= $pos.depth; depth += 1) {
    if ($pos.node(depth).type.name === name) {
      return depth;
    }
  }

  return 0;
}

/**
 * Where blocks inserted at `pos` go: one block (blockInsertPoint), or a run
 * of them (a template). Never into the middle of a line: the old editor's
 * "+" put a new block after the current one, and so does this. In an empty
 * line, `pos` itself, so the blocks take the line's place (Tiptap's
 * insertContentAt replaces an empty line). After a line with text, just
 * after that line, at the deepest level that takes the blocks there (`fits`,
 * asked of each level's node with the index they would go in at): still in a
 * list item, a cell or a callout. Blocks with a table (`table`) never go
 * into a table: they go after the outermost one. Between blocks, `pos`
 * itself.
 */
export function insertPoint(
  doc: ProseMirrorNode,
  pos: number,
  fits: (parent: ProseMirrorNode, index: number) => boolean,
  table: boolean,
): number {
  const $pos = doc.resolve(pos);
  // The block to go after: a table's outermost table, else the line.
  let depth = table ? outermost($pos, 'table') : 0;
  if (depth === 0) {
    const line = $pos.parent;
    if (!line.isTextblock || (line.content.size === 0 && !line.type.spec.code)) {
      return pos;
    }
    depth = $pos.depth;
  }
  for (; depth > 0; depth -= 1) {
    if (fits($pos.node(depth - 1), $pos.index(depth - 1) + 1)) {
      return $pos.after(depth);
    }
  }

  return pos;
}

/** Where a block of `type` inserted at `pos` goes (insertPoint). */
export function blockInsertPoint(doc: ProseMirrorNode, pos: number, type: NodeType): number {
  return insertPoint(doc, pos, (parent, index) => parent.canReplaceWith(index, index, type), type.name === 'table');
}

/**
 * Inserts one block for the "+" sheet or "/": where the selection ends (or
 * at `at`), placed by blockInsertPoint, so a line is never split and
 * nothing selected is replaced. Then hands `place` the transaction and
 * where the block landed, to put the caret in it. One transaction, one undo
 * step.
 */
export function insertBlock(
  chain: ChainedCommands,
  block: JSONContent,
  place: (tr: Transaction, pos: number) => void,
  at?: number,
): ChainedCommands {
  return chain.command(({ tr, commands }) => {
    const start = tr.steps.length;
    const type = tr.doc.type.schema.nodes[String(block.type)];
    const from = at ?? tr.selection.to;
    const point = type ? blockInsertPoint(tr.doc, from, type) : from;
    if (!commands.insertContentAt({ from: point, to: point }, block, SAFE_INSERT)) {
      return false;
    }
    const pos = landedAt(tr, start, String(block.type));
    if (pos >= 0) {
      place(tr, pos);
    }

    return true;
  });
}
