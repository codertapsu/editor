import type { EN } from './en.js';

/**
 * The words of the sheet that crops, turns and draws on a picture, in
 * Vietnamese, by key: those only its chunk asks for (mobile/picture-sheet.tsx).
 * The code that loads the chunk (use-picture-edit.tsx) adds them to the
 * editor's as it comes (addEditorWords), so they are no part of the editor's
 * first load.
 */
export const PICTURE_EDIT_VI = {
  'rich-editor.picture-opening': 'Đang mở ảnh…',
  'rich-editor.picture-unread': 'Không mở được ảnh này để chỉnh sửa. Hãy kiểm tra kết nối rồi thử lại.',
  'rich-editor.picture-still': 'Ảnh động sẽ đứng yên sau khi chỉnh sửa.',
  'rich-editor.picture-crop': 'Cắt',
  'rich-editor.picture-turn': 'Xoay trái',
  'rich-editor.picture-pen': 'Bút vẽ',
  'rich-editor.picture-arrow': 'Mũi tên',
  'rich-editor.picture-save': 'Lưu',
  'rich-editor.picture-saving': 'Đang lưu…',
  'rich-editor.picture-not-saved': 'Không lưu được ảnh. Hãy thử lại.',
  'rich-editor.picture-frame': 'Khung cắt: dùng phím mũi tên để di chuyển, giữ Shift để đổi kích thước',
  'rich-editor.picture-color': 'Màu vẽ',
  'rich-editor.picture-discard': 'Bỏ những gì vừa chỉnh sửa?',
  'rich-editor.picture-discard-yes': 'Bỏ',
  'rich-editor.picture-discard-no': 'Chỉnh tiếp',
} satisfies Partial<Record<keyof typeof EN, string>>;
