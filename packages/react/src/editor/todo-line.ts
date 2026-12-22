import { chipAsText } from '@codertapsu/editor-core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import type { TodoChip } from '../models/todo-chip.model.js';
import type { TodoLine } from '../models/todo-line.model.js';

import { storedChip } from './chip-view.js';
import { findAgain, type TrackedChanges } from './track-changes.js';

/** What a leaf of the line says: a chip as chipAsText says it, a line break as one, as editor-core's docTodos reads them. */
const leafText = (leaf: ProseMirrorNode): string =>
  leaf.type.name === 'mention' ? chipAsText(leaf.attrs) : leaf.type.name === 'hardBreak' ? '\n' : '';

/**
 * A to-do item as a to-do action is given it: its own line (its first text
 * block, as docTodos reads it, without the items nested under it) as text,
 * the chips on that line in order as stored, and whether it is ticked.
 */
export function todoLine(item: ProseMirrorNode): TodoLine {
  const line = item.firstChild?.isTextblock ? item.firstChild : null;
  const chips: TodoChip[] = [];
  line?.forEach((node) => {
    if (node.type.name === 'mention') {
      chips.push(storedChip(node.attrs));
    }
  });

  return {
    text: line ? line.textBetween(0, line.content.size, undefined, leafText).trim() : '',
    chips,
    checked: item.attrs['checked'] === true,
  };
}

/** A to-do as it was when an action was tapped for it, and every change since. */
export interface TodoFollowed {
  /** Just before the item, then. */
  from: number;
  /** The item, then. */
  node: ProseMirrorNode;
  changes: TrackedChanges;
}

/**
 * Where a to-do is now (just before the item), followed from the tap
 * through every change since, typed or a collaborator's: the item whose
 * line (its first child) the start of its line maps to, which its own
 * words, its tick and a change to its attributes leave in place. Enter at
 * the start of the line splits the item there, leaving an empty to-do above
 * and taking the line down into the one made below (Tiptap moves the tick
 * with it): the start of the line goes down with it, where the place just
 * inside the item would stay in the empty one. Unless the place just inside
 * the item maps as deleted: the item then went whole, or its line was
 * joined into the line above, where the start of its line now lies. Else,
 * as findAgain does after a collaborator's change rewrote the list around
 * it, the one item equal to it as it was. Null where it is gone, or cannot
 * be told from another.
 */
export function todoNow(doc: ProseMirrorNode, todo: TodoFollowed): number | null {
  const { moves } = todo.changes;
  if (!moves.mapResult(todo.from + 1).deleted) {
    const $line = doc.resolve(moves.map(todo.from + 2));
    if ($line.index(-1) === 0 && $line.node(-1).type.name === 'taskItem') {
      return $line.before(-1);
    }
  }

  return findAgain(doc, todo.changes, todo.from, (node) => node.eq(todo.node));
}
