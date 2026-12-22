import type { EN } from './en.js';

/**
 * The shortcuts sheets' own words in Vietnamese, by key: those only their
 * chunk asks for (shortcuts-chunk.ts: the keyboard's list of shortcuts, in
 * desktop/shortcuts-sheet.tsx and editor/shortcuts.ts, and the typing tips,
 * in mobile/typing-tips-sheet.tsx), each with en.ts's placeholders. The
 * chunk adds them to the editor's as its code loads (addEditorWords), so
 * they are no part of the editor's first load. The sheets' names, which
 * More shows, are said by the first load, and so are the names the list
 * shares with the toolbar's buttons: they stay in vi.ts.
 */
export const SHORTCUTS_VI = {
  'rich-editor.shortcuts-search': 'Tìm phím tắt',
  'rich-editor.shortcuts-none': 'Không có phím tắt nào khớp.',
  'rich-editor.shortcuts-text': 'Văn bản',
  'rich-editor.shortcuts-blocks': 'Khối',
  'rich-editor.shortcuts-lists': 'Danh sách',
  'rich-editor.shortcuts-moving': 'Di chuyển',
  'rich-editor.shortcuts-links': 'Liên kết',
  'rich-editor.shortcuts-tables': 'Bảng',
  'rich-editor.shortcut-line-break': 'Ngắt dòng',
  'rich-editor.shortcut-leave-block': 'Ra khỏi khối',
  'rich-editor.shortcut-next-cell': 'Ô tiếp theo',
  'rich-editor.shortcut-previous-cell': 'Ô trước đó',
  'rich-editor.key-space': 'Dấu cách',
  'rich-editor.typing-tips-hint': 'Gõ theo mẫu khi viết: ở đầu dòng để tạo khối, quanh chữ để định dạng chữ.',
} satisfies Partial<Record<keyof typeof EN, string>>;
