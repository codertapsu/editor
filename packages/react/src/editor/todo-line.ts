import { chipAsText } from '@codertapsu/editor-core';
import type { Editor, EditorEvents } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Mapping } from '@tiptap/pm/transform';

import type { TodoChip } from '../models/todo-chip.model.js';
import type { TodoLine } from '../models/todo-line.model.js';

import { storedChip } from './chip-view.js';
import type { TodoAt } from './todo-at.js';
import { findAgain } from './track-changes.js';

/** What a leaf of the line says: a chip as chipAsText says it, a line break as one, as editor-core's docTodos reads them. */
const leafText = (leaf: ProseMirrorNode): string =>
  leaf.type.name === 'mention' ? chipAsText(leaf.attrs) : leaf.type.name === 'hardBreak' ? '\n' : '';

/**
 * A to-do item as a to-do action is given it: its own line (its first text
 * block, as docTodos reads it, without the items nested under it) as text,
 * the chips on that line in order as stored, the words and the chips in the
 * order they stand in, and whether it is ticked.
 */
export function todoLine(item: ProseMirrorNode): TodoLine {
  const line = item.firstChild?.isTextblock ? item.firstChild : null;
  const chips: TodoChip[] = [];
  const parts: (string | TodoChip)[] = [];
  line?.forEach((node) => {
    if (node.type.name === 'mention') {
      const chip = storedChip(node.attrs);
      chips.push(chip);
      parts.push(chip);

      return;
    }
    const words = node.text ?? leafText(node);
    const last = parts.at(-1);
    if (typeof last === 'string') {
      parts[parts.length - 1] = last + words;
    } else if (words) {
      parts.push(words);
    }
  });

  return {
    text: line ? line.textBetween(0, line.content.size, undefined, leafText).trim() : '',
    chips,
    parts,
    checked: item.attrs['checked'] === true,
  };
}

/**
 * A to-do an action runs for, as the newest change that found it again
 * left it (followTodo): where it was then, what it was then, and every
 * change since.
 */
export interface TodoFollowed {
  /** Just before the item, then. */
  from: number;
  /** The item, then. */
  node: ProseMirrorNode;
  /** Maps a position from then to the document now. */
  moves: Mapping;
}

/** A to-do followed (TodoFollowed) through every change, until `stop` is called. */
export interface TodoFollower extends TodoFollowed {
  stop(): void;
}

/**
 * Where a to-do is now (just before the item), followed through every
 * change since, typed or a collaborator's: the item whose line (its first
 * child) the start of its line maps to, which its own words, its tick and
 * a change to its attributes leave in place. Enter at the start of the line
 * splits the item there, leaving an empty to-do above and taking the line
 * down into the one made below (Tiptap moves the tick with it): the start of
 * the line goes down with it, where the place just inside the item would
 * stay in the empty one. Unless the place just inside the item maps as
 * deleted: the item then went whole, or its line was joined into the line
 * above, where the start of its line now lies. Else, as findAgain does
 * after a collaborator's change rewrote the list around it (y-tiptap
 * replaces a changed block whole), the one to-do item whose line is the
 * line it had: its line alone, as its tick and the items nested under it
 * may have changed with the list. Null where it is gone, or cannot be told
 * from another.
 */
export function todoNow(doc: ProseMirrorNode, todo: TodoFollowed): number | null {
  if (!todo.moves.mapResult(todo.from + 1).deleted) {
    const $line = doc.resolve(todo.moves.map(todo.from + 2));
    if ($line.index(-1) === 0 && $line.node(-1).type.name === 'taskItem') {
      return $line.before(-1);
    }
  }
  const line = todo.node.firstChild;

  return line
    ? findAgain(doc, todo, todo.from, (node) => node.type.name === 'taskItem' && node.firstChild?.eq(line) === true)
    : null;
}

/**
 * Follows the to-do at `at` through every change the editor applies from
 * now on, typed or a collaborator's (Tiptap's appended transactions too).
 * After each change that finds it again (todoNow), where it is and what it
 * is then become what the next change is followed from, and the moves start
 * afresh. So a to-do this person typed in or ticked, or a collaborator
 * ticked, is still found by its line once a collaborator's change rewrote
 * its list; and the moves do not grow through a long run. A collaborator's
 * words in its very line, though, come with such a change, and lose it.
 * Stop it once the action is done.
 */
export function followTodo(editor: Editor, at: TodoAt): TodoFollower {
  const todo: TodoFollowed = { from: at.pos, node: at.node, moves: new Mapping() };
  const follow = ({ transaction, appendedTransactions }: EditorEvents['transaction']) => {
    for (const tr of [transaction, ...appendedTransactions]) {
      todo.moves.appendMapping(tr.mapping);
    }
    const { doc } = editor.state;
    const pos = todoNow(doc, todo);
    const node = pos === null ? null : doc.nodeAt(pos);
    if (pos !== null && node) {
      todo.from = pos;
      todo.node = node;
      todo.moves = new Mapping();
    }
  };
  editor.on('transaction', follow);

  return Object.assign(todo, { stop: () => editor.off('transaction', follow) });
}
