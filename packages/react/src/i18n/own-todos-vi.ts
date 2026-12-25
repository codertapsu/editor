import type { EN } from './en.js';

/**
 * What the editor says in Vietnamese where a to-do and the task made of it
 * could not be done together, by key: the words only that chunk asks for
 * (editor/own-todos.ts), each with en.ts's placeholders. The code that loads
 * the chunk (chip-view.ts) adds them to the editor's as it comes
 * (addEditorWords), so they are no part of the editor's first load.
 */
export const OWN_TODOS_VI = {
  'rich-editor.todo-task-elsewhere': 'Việc này chỉ thay đổi được ở trang của nó.',
  'rich-editor.todo-task-not-allowed': 'Bạn không có quyền cập nhật việc này.',
  'rich-editor.todo-task-failed': 'Không cập nhật được việc này. Hãy kiểm tra kết nối rồi thử lại.',
} satisfies Partial<Record<keyof typeof EN, string>>;
