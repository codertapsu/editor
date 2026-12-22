import type { Editor } from '@tiptap/react';
import { type Dispatch, type RefObject, type SetStateAction, useReducer, useRef } from 'react';

import type { EditorNotice } from './models/editor-notice.model.js';
import type { TodoAction } from './models/todo-action.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type TodoCode = typeof import('./editor/todo-actions.js');

/**
 * What runs a to-do action (editor/todo-actions.ts): reading the to-do's
 * line, calling the host's action with it, following the to-do, and the
 * chip it gives back. A chunk of its own, off the first load, as most notes
 * never run one: it starts loading as the buttons first show in a to-do
 * (TodoActionButtons), in one request for the page, so that it is in by the
 * time of a tap, which then runs the action through it at once
 * (`todoCode`). One that fails to load is forgotten, and asked for again at
 * the next need: the buttons showing again, or a tap.
 */
let todoLoading: Promise<TodoCode> | null = null;
let todoCode: TodoCode | null = null;

export function loadTodoCode(): Promise<TodoCode> {
  todoLoading ??= import(/* webpackChunkName: "editor-todo-actions" */ './editor/todo-actions.js').then(
    (code) => {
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
 * where the chunk could not load.
 */
export function useTodoActions(editor: Editor | null, options: TodoActionsOptions): TodoActions | null {
  const latest = useRef(options);
  latest.current = options;
  // The buttons are drawn again as an action starts and ends.
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const { actions } = options;
  if (!editor || !actions?.length) {
    return null;
  }

  const press = (action: TodoAction) => {
    if (todoCode) {
      todoCode.pressTodoAction(editor, action, latest, redraw);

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
