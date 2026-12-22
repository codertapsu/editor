import type { EN } from './en.js';

/**
 * The to-do actions' own words in Vietnamese, by key: those only their
 * chunk asks for (editor/todo-actions.ts, what runs an action), each with
 * en.ts's placeholders: what the notice says when an action fails, and when
 * it was done but its chip could not be added. The code that loads the
 * chunk (use-todo-actions.ts) adds them to the editor's as it comes
 * (addEditorWords), so they are no part of the editor's first load. What a
 * button says while its action works, and what a tap says before the chunk
 * is in or where it cannot load, are said by the first load, before the
 * chunk comes or without it: they stay in vi.ts.
 */
export const TODO_ACTIONS_VI = {
  'rich-editor.todo-action-failed': 'Không thực hiện được: {{ label }}',
  'rich-editor.todo-action-not-added': 'Đã xong: {{ label }}, nhưng không thêm được liên kết vào việc cần làm.',
} satisfies Partial<Record<keyof typeof EN, string>>;
