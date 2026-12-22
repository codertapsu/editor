import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import type { RefObject } from 'react';

import type { TodoAction } from '../models/todo-action.model.js';
import type { TodoChip } from '../models/todo-chip.model.js';
import type { TodoRunOptions } from '../use-todo-actions.js';

import { afterComposition } from './after-composition.js';
import { chipFits } from './chip-fits.js';
import { todoAt } from './todo-at.js';
import { followTodo, type TodoFollower, todoLine, todoNow } from './todo-line.js';
import { closeUndoStep } from './undo-step.js';
import { undoState } from './y-keys.js';

/**
 * The to-do actions' own Vietnamese, which comes with this chunk: the code
 * that loads it (use-todo-actions.ts) adds it to the editor's words as it
 * comes, before a tap runs an action through it. Exported, so that it goes
 * by a value the app takes from the chunk, which no build drops
 * (addEditorWords says why).
 */
export { TODO_ACTIONS_VI } from '../i18n/todo-actions-vi.js';

/** An action running for a to-do: which one, its label for what the notice says, and the to-do, followed since the tap. */
interface TodoRun {
  id: string;
  label: string;
  todo: TodoFollower;
}

/** The actions running in each editor, a to-do each. */
const runs = new WeakMap<Editor, readonly TodoRun[]>();

/** The id of the action running in `editor` for the to-do just after `pos` (todoAt), else null. */
export function todoRunning(editor: Editor, pos: number): string | null {
  return runs.get(editor)?.find((run) => todoNow(editor.state.doc, run.todo) === pos)?.id ?? null;
}

/** Cancelled in the host's own UI: an AbortError, which nothing is said about. */
const cancelled = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';

/**
 * The chip an action gave back, as editor-core keeps one: the kind it names
 * (at most 32 characters; a person's, 'user', too, as an action that
 * assigns the to-do may give back), its whole id (at most 128 characters:
 * one cut short would point elsewhere) and its label (cut at 512). Null for
 * anything else. A kind missing or empty is refused, never taken for a
 * person's: a task's id would then show as a person, and a host might
 * notify someone of it.
 */
function chipOf(value: unknown): TodoChip | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { kind, id, label } = value as Partial<Record<keyof TodoChip, unknown>>;
  const name = typeof kind === 'string' ? kind.trim() : '';
  const key = typeof id === 'string' ? id.trim() : '';

  return name !== '' && name.length <= 32 && key !== '' && key.length <= 128
    ? { kind: name, id: key, label: typeof label === 'string' ? label.trim().slice(0, 512) : '' }
    : null;
}

/**
 * Once no word is being composed, or the editor is gone: a chip added in
 * the middle of one (an Android keyboard composes each word, Telex and VNI
 * too) would move the keyboard's place in the text under it. A keyboard may
 * start on the next word before the task the wait ends in: it then waits
 * for that one too, until none is being composed.
 */
function composed(editor: Editor): Promise<void> {
  if (editor.isDestroyed || !editor.view.composing) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const stopWaiting = afterComposition(editor, () => {
      editor.off('destroy', gone);
      resolve(composed(editor));
    });
    const gone = () => {
      stopWaiting();
      resolve();
    };
    editor.on('destroy', gone);
  });
}

/**
 * Adds `chip` at the end of the to-do's own line, found again where every
 * change since the tap moved it (todoNow), after a space unless the line
 * is empty or ends in one already: one transaction, closed off on both
 * sides, so that one Undo takes the chip away alone, whatever was typed
 * just before or comes just after. The caret, or the selection, stays
 * where it is, as do the marks it will type with; an address the line ends
 * in is not made a link by the space. False where the editor no longer
 * takes edits, the to-do is gone, or a chip cannot go at its line's end.
 */
function addChip(editor: Editor, run: TodoRun, chip: TodoChip): boolean {
  const { state } = editor;
  const mention = state.schema.nodes['mention'];
  const at = editor.isEditable ? todoNow(state.doc, run.todo) : null;
  const line = at === null ? null : state.doc.nodeAt(at)?.firstChild;
  if (!mention || at === null || !line?.isTextblock) {
    return false;
  }
  // Into the item, into its line, past what the line holds.
  const end = at + 2 + line.content.size;
  if (!chipFits(state, end, end)) {
    return false;
  }
  const last = line.lastChild;
  const spaced = last !== null && !(last.isText ? /\s$/.test(last.text ?? '') : last.type.name === 'hardBreak');
  const added = mention.create({ kind: chip.kind, id: chip.id, label: chip.label });
  const tr = state.tr.insert(end, spaced ? [state.schema.text(' '), added] : [added]);
  const { selection } = state;
  // A caret at the line's end stays before the chip, as one anywhere else stays put.
  if (selection instanceof TextSelection) {
    tr.setSelection(
      TextSelection.create(tr.doc, tr.mapping.map(selection.anchor, -1), tr.mapping.map(selection.head, -1)),
    );
  }
  tr.setStoredMarks(state.storedMarks).setMeta('preventAutolink', true);
  undoState(state)?.undoManager.stopCapturing();
  editor.view.dispatch(closeHistory(tr));
  closeUndoStep(editor);

  return true;
}

/**
 * Finishes a to-do action once the host's work is done (`result`). A chip
 * it gives back goes at the end of the to-do's own line (addChip), once no
 * word is being composed; where it cannot (the to-do gone, the editor no
 * longer taking edits, no chip the editor keeps), the notice says the
 * action was done but its link could not be added. An action cancelled in
 * the host's own UI (an AbortError) says nothing, and any other failure
 * says so in the notice, with the action's label alone. What the error
 * says is the host's, in no words a reader should see, and the to-do's
 * text, which the action was given, is never written anywhere.
 */
async function finishTodoAction(
  editor: Editor,
  run: TodoRun,
  result: Promise<TodoChip | void>,
  { notify, translate }: TodoRunOptions,
): Promise<void> {
  let value: unknown;
  try {
    value = await result;
  } catch (error) {
    if (!cancelled(error) && !editor.isDestroyed) {
      notify({
        text: translate.current('rich-editor.todo-action-failed', "Couldn't: {{ label }}", { label: run.label }),
        undo: false,
      });
    }

    return;
  }
  if (value === undefined || value === null || editor.isDestroyed) {
    return;
  }
  await composed(editor);
  if (editor.isDestroyed) {
    return;
  }
  const chip = chipOf(value);
  if (!chip || !addChip(editor, run, chip)) {
    notify({
      text: translate.current(
        'rich-editor.todo-action-not-added',
        "Done: {{ label }}, but its link couldn't be added to the to-do.",
        { label: run.label },
      ),
      undo: false,
    });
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
 * once the action is done (followTodo); meanwhile its buttons show it is
 * working (`redraw`), and what the action gives back is finished with the
 * newest of `options` (finishTodoAction).
 */
export function pressTodoAction(
  editor: Editor,
  action: TodoAction,
  options: RefObject<TodoRunOptions>,
  redraw: () => void,
): void {
  const at = todoAt(editor.state);
  if (!at || !editor.isEditable || todoRunning(editor, at.pos) !== null) {
    return;
  }
  const todo = followTodo(editor, at);
  let result: Promise<TodoChip | void>;
  try {
    result = Promise.resolve(action.run(todoLine(at.node)));
  } catch (error) {
    // An action that throws, rather than rejects, fails the same way.
    result = Promise.reject(error);
  }
  const run: TodoRun = { id: action.id, label: action.label, todo };
  runs.set(editor, [...(runs.get(editor) ?? []), run]);
  redraw();
  const finish = () => {
    void finishTodoAction(editor, run, result, options.current).finally(() => {
      todo.stop();
      runs.set(editor, runs.get(editor)?.filter((other) => other !== run) ?? []);
      redraw();
    });
  };
  result.then(finish, finish);
}
