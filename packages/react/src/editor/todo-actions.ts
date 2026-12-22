import type { Editor } from '@tiptap/core';
import type { RefObject } from 'react';

import type { TodoAction } from '../models/todo-action.model.js';
import type { TodoChip } from '../models/todo-chip.model.js';
import type { TodoActionsOptions } from '../use-todo-actions.js';

import { todoAt } from './todo-at.js';
import { type TodoFollowed, todoLine, todoNow } from './todo-line.js';
import { trackChanges } from './track-changes.js';

/** An action running for a to-do: which one, its label for what the notice says, and the to-do followed since the tap. */
interface TodoRun extends TodoFollowed {
  id: string;
  label: string;
}

/** The actions running in each editor, a to-do each. */
const runs = new WeakMap<Editor, readonly TodoRun[]>();

/** The id of the action running in `editor` for the to-do just after `pos` (todoAt), else null. */
export function todoRunning(editor: Editor, pos: number): string | null {
  return runs.get(editor)?.find((run) => todoNow(editor.state.doc, run) === pos)?.id ?? null;
}

/** Cancelled in the host's own UI: an AbortError, which nothing is said about. */
const cancelled = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';

/**
 * Finishes a to-do action once the host's work is done (`result`): an
 * action cancelled in the host's own UI (an AbortError) says nothing, and
 * any other failure says so in the notice, with the action's label alone.
 * What the error says is the host's, in no words a reader should see, and
 * the to-do's text, which the action was given, is never written anywhere.
 */
async function finishTodoAction(
  editor: Editor,
  run: TodoRun,
  result: Promise<TodoChip | void>,
  { notify, translate }: TodoActionsOptions,
): Promise<void> {
  try {
    await result;
  } catch (error) {
    if (!cancelled(error) && !editor.isDestroyed) {
      notify({
        text: translate.current('rich-editor.todo-action-failed', "Couldn't: {{ label }}", { label: run.label }),
        undo: false,
      });
    }
  }
}

/**
 * Runs `action` for the to-do the selection lies within, at once, inside
 * the tap (useTodoActions), before anything else happens (no await, no
 * state of the editor's set), so that a host may open its own sheet or
 * window there: with the to-do's own line as text, its chips as stored, and
 * whether it is ticked (todoLine). Nothing where the editor no longer takes
 * edits, or an action already runs for that to-do. From then on every
 * change, typed or a collaborator's, is followed, to find the to-do again
 * once the action is done (todoNow); meanwhile its buttons show it is
 * working (`redraw`), and what the action gives back is finished with the
 * newest of `options` (finishTodoAction).
 */
export function pressTodoAction(
  editor: Editor,
  action: TodoAction,
  options: RefObject<TodoActionsOptions>,
  redraw: () => void,
): void {
  const at = todoAt(editor.state);
  if (!at || !editor.isEditable || todoRunning(editor, at.pos) !== null) {
    return;
  }
  const changes = trackChanges(editor);
  let result: Promise<TodoChip | void>;
  try {
    result = Promise.resolve(action.run(todoLine(at.node)));
  } catch (error) {
    // An action that throws, rather than rejects, fails the same way.
    result = Promise.reject(error);
  }
  const run: TodoRun = { id: action.id, label: action.label, from: at.pos, node: at.node, changes };
  runs.set(editor, [...(runs.get(editor) ?? []), run]);
  redraw();
  const finish = () => {
    void finishTodoAction(editor, run, result, options.current).finally(() => {
      changes.stop();
      runs.set(editor, runs.get(editor)?.filter((other) => other !== run) ?? []);
      redraw();
    });
  };
  result.then(finish, finish);
}
