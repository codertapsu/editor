import { type Editor, useEditorState } from '@tiptap/react';
import { useEffect } from 'react';

import { todoAt } from '../editor/todo-at.js';
import { ICON_PATHS } from '../icons/icon-paths.js';
import type { IconName } from '../models/icon-name.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';
import { loadTodoCode, type TodoActions } from '../use-todo-actions.js';

import { DockButton, Icon } from './dock-button.js';

/** The icon the host names where it is one of the editor's, else a to-do's own. */
const iconOf = (name: string | undefined): IconName =>
  name !== undefined && Object.prototype.hasOwnProperty.call(ICON_PATHS, name) ? (name as IconName) : 'task_alt';

/**
 * The host's to-do actions (EditorHost.todoActions), a button each with its
 * label beside its icon, while the selection lies within one to-do item: in
 * the dock's text row, right after Italic, and last in the selection
 * toolbar (`divided` from the buttons before). The action running for that to-do
 * shows it is working, and every action of that to-do is unavailable until
 * it ends: a second tap starts nothing. As they first show, what runs an
 * action starts loading (loadTodoCode), to be in by the time of a tap.
 */
export function TodoActionButtons({
  editor,
  todo,
  divided = false,
  translate: t,
}: {
  editor: Editor;
  todo: TodoActions;
  divided?: boolean;
  translate: EditorTranslate;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = todoAt(e.state);

      return { inTodo: at !== null, running: at ? todo.running(at.pos) : null };
    },
  });
  useEffect(() => {
    if (state.inTodo) {
      // Asked for again as they show again, where it failed to load.
      loadTodoCode().catch(() => undefined);
    }
  }, [state.inTodo]);
  if (!state.inTodo) {
    return null;
  }

  return (
    <>
      {divided && <span className="zre-dock__divider" aria-hidden="true" />}
      {todo.actions.map((action) => (
        <DockButton
          key={action.id}
          label={action.label}
          text={action.label}
          busy={state.running === action.id}
          disabled={state.running !== null}
          disabledReason={t('rich-editor.todo-action-working', 'Working…')}
          onPress={() => todo.press(action)}>
          <Icon name={iconOf(action.icon)} />
        </DockButton>
      ))}
    </>
  );
}
