import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useReducer, useRef } from 'react';

import type { EditorNotice } from './models/editor-notice.model.js';
import type { TodoAction } from './models/todo-action.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';

type TodoCode = typeof import('./editor/todo-actions.js');

/**
 * What runs a to-do action (editor/todo-actions.ts): reading the to-do's
 * line, calling the host's action with it, following the to-do, and the
 * chip it gives back, with the Vietnamese only it says, which is added to
 * the editor's words as it comes (addEditorWords). A chunk of its own, off
 * the first load, as most notes never run one: it starts loading as the
 * buttons first show in a to-do (TodoActionButtons), in one request for the
 * page, so that it is in by the time of a tap, which then runs the action
 * through it at once (`todoCode`). One that fails to load is forgotten, and
 * asked for again at the next need: the buttons showing again, or a tap.
 */
let todoLoading: Promise<TodoCode> | null = null;
let todoCode: TodoCode | null = null;

export function loadTodoCode(): Promise<TodoCode> {
  todoLoading ??= import(/* webpackChunkName: "editor-todo-actions" */ './editor/todo-actions.js').then(
    (code) => {
      addEditorWords(code.TODO_ACTIONS_VI);
      todoCode = code;

      return code;
    },
    (error: unknown) => {
      todoLoading = null;
      throw error;
    },
  );

  return todoLoading;
}

export interface TodoActionsOptions {
  /** The host's actions (EditorHost.todoActions) where the surface offers them (PROFILE_TOOLS); none shows without. */
  actions: readonly TodoAction[] | undefined;
  /** The notice under the editor: an action that failed says so there, and a chip that could not be added. */
  notify: Dispatch<SetStateAction<EditorNotice | null>>;
  translate: RefObject<EditorTranslate>;
}

/**
 * What runs an action (pressTodoAction) says how it ended with: `notify`
 * takes a notice only, which the to-do actions remember as their own, for
 * the next tap that runs one to take away (useTodoActions); `translate`,
 * the editor's words.
 */
export interface TodoRunOptions {
  notify: (notice: EditorNotice) => void;
  translate: RefObject<EditorTranslate>;
}

/** What the dock's text row and the selection toolbar offer in a to-do. */
export interface TodoActions {
  actions: readonly TodoAction[];
  /** The id of the action running for the to-do just after `pos` (todoAt), else null. */
  running: (pos: number) => string | null;
  /** Runs `action` for the to-do the selection lies within, inside the tap. */
  press: (action: TodoAction) => void;
}

/**
 * The host's to-do actions (EditorHost.todoActions), for the buttons the
 * dock's text row and the selection toolbar show in a to-do item: null
 * where the host lends none, or the surface offers none.
 *
 * All a press does is the chunk's (pressTodoAction), at once, inside the
 * tap, so that a host may open its own sheet or window there. A tap before
 * the chunk is in, on a slow connection, runs nothing, as a window the
 * action opened once the tap is over would be refused: the notice asks to
 * try again in a moment, as More options does for Markdown, and says so
 * where the chunk could not load. Once it is in, a tap runs the action, and
 * takes away what the to-do actions said last: "Getting ready…", that the
 * chunk could not load, that an action failed or that its chip could not be
 * added. The notice does not say which to-do it was about, so beside the
 * action now running it would read as that one's, and invite another tap:
 * a second task, in the host.
 */
export function useTodoActions(editor: Editor | null, options: TodoActionsOptions): TodoActions | null {
  // What the to-do actions said last, as it may still show: theirs to take away (press).
  const said = useRef<EditorNotice | null>(null);
  const given: TodoRunOptions = {
    notify: (notice) => {
      said.current = notice;
      options.notify(notice);
    },
    translate: options.translate,
  };
  const latest = useRef(given);
  latest.current = given;
  // The buttons are drawn again as an action starts and ends.
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const { actions } = options;
  if (!editor || !actions?.length) {
    return null;
  }

  const press = (action: TodoAction) => {
    const code = todoCode;
    code?.pressTodoAction(editor, action, latest, redraw);
    if (code) {
      // Out of date now that an action runs, whichever to-do it was about. Only their own, the very
      // notice: one the editor said since stays, as would one that only reads the same.
      const shown = said.current;
      said.current = null;
      if (shown) {
        options.notify((current) => (current === shown ? null : current));
      }

      return;
    }
    const t = latest.current.translate.current;
    const say = (text: string) => latest.current.notify({ text, undo: false });
    say(t('rich-editor.todo-action-preparing', 'Getting ready… Try again in a moment.'));
    loadTodoCode().catch(() =>
      say(t('rich-editor.todo-action-unavailable', "Couldn't load this action. Check your connection and try again.")),
    );
  };

  return { actions, running: (pos) => todoCode?.todoRunning(editor, pos) ?? null, press };
}
