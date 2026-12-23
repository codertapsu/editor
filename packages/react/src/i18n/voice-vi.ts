import type { EN } from './en.js';

/**
 * The voice sheet's own words in Vietnamese, by key: those only its chunk
 * asks for (mobile/voice-sheet.tsx). The code that loads the chunk
 * (use-voice-notes.tsx) adds them to the editor's as it comes
 * (addEditorWords), so they are no part of the editor's first load.
 */
export const VOICE_VI = {
  'rich-editor.voice-asking': 'Đang mở micrô…',
  'rich-editor.voice-recording': 'Đang ghi âm',
  'rich-editor.voice-recorded': 'Đã ghi {{ time }}',
  'rich-editor.voice-limit': 'Dài nhất {{ time }}, rồi tự dừng.',
  'rich-editor.voice-stop': 'Dừng',
  'rich-editor.voice-again': 'Ghi lại',
  'rich-editor.voice-denied':
    'Micrô chưa được cho phép. Hãy cho phép trong cài đặt của trình duyệt hoặc ứng dụng, rồi thử lại.',
  'rich-editor.voice-missing': 'Không tìm thấy micrô trên máy này.',
  'rich-editor.voice-failed':
    'Không ghi âm được. Hãy xem trong cài đặt của máy ứng dụng này đã được dùng micrô chưa, hoặc có ứng dụng khác đang dùng nó.',
  'rich-editor.voice-cut': 'Đã dừng vì bạn rời ứng dụng, hoặc micrô bị ngắt. Phần đã nói vẫn còn.',
  'rich-editor.voice-file': 'Ghi âm {{ date }}',
} satisfies Partial<Record<keyof typeof EN, string>>;
