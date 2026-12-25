import type { EN } from './en.js';

/**
 * What the editor says in Vietnamese of a recording turned into text, by key:
 * the words only that chunk asks for (editor/transcribe.ts). The code that
 * loads it (use-speech-to-text.ts) adds them to the editor's as it comes
 * (addEditorWords), so they are no part of the editor's first load; what the
 * file's own button says, and what a press says where the chunk cannot load,
 * stay in vi.ts.
 */
export const TRANSCRIBE_VI = {
  'rich-editor.transcribe-done': 'Phần chữ ở ngay dưới bản ghi âm.',
  'rich-editor.transcribe-empty': 'Không nghe thấy lời nào trong bản ghi âm này.',
  'rich-editor.transcribe-gone': 'Bản ghi âm không còn ở đây, nên phần chữ của nó không được thêm vào.',
  'rich-editor.transcribe-off': 'Hiện không chuyển được lời nói thành chữ.',
  'rich-editor.transcribe-busy': 'Đang có quá nhiều bản ghi âm được chuyển thành chữ. Hãy thử lại sau.',
} satisfies Partial<Record<keyof typeof EN, string>>;
