import type { EN } from './en.js';

/**
 * Version history's own words in Vietnamese, by key: those only its sheet's
 * chunk asks for (mobile/history-sheet.tsx and editor/history-list.ts), each
 * with en.ts's placeholders. The sheet adds them to the editor's as its code
 * loads (addEditorWords), so they are no part of the editor's first load.
 * Its More entry, the notice that says the sheet cannot load and the one
 * that says a version was restored are said by the first load: they stay in
 * vi.ts.
 */
export const HISTORY_VI = {
  'rich-editor.history-loading': 'Đang tải các phiên bản…',
  'rich-editor.history-load-failed': 'Không tải được các phiên bản.',
  'rich-editor.history-retry': 'Thử lại',
  'rich-editor.history-empty': 'Chưa có phiên bản nào.',
  'rich-editor.history-today': 'Hôm nay',
  'rich-editor.history-yesterday': 'Hôm qua',
  'rich-editor.history-undated': 'Không rõ thời gian',
  'rich-editor.history-when': '{{ day }} lúc {{ time }}',
  'rich-editor.history-created': 'Đã tạo',
  'rich-editor.history-automatic': 'Tự động lưu',
  'rich-editor.history-manual': 'Lưu thủ công',
  'rich-editor.history-pre-restore': 'Trước khi khôi phục',
  'rich-editor.history-save': 'Lưu phiên bản này',
  'rich-editor.history-name': 'Tên (không bắt buộc)',
  'rich-editor.history-name-hint': 'Tối đa {{ count }} ký tự.',
  'rich-editor.history-save-submit': 'Lưu',
  'rich-editor.history-saving': 'Đang lưu…',
  'rich-editor.history-saved': 'Đã lưu phiên bản.',
  'rich-editor.history-save-failed': 'Không lưu được phiên bản này. Hãy thử lại.',
  'rich-editor.history-version-loading': 'Đang tải phiên bản này…',
  'rich-editor.history-version-failed': 'Không tải được phiên bản này.',
  'rich-editor.history-newer':
    'Phiên bản này được lưu bằng trình soạn thảo mới hơn. Bạn có thể xem và sao chép văn bản ở đây, nhưng không khôi phục được.',
  'rich-editor.history-copy': 'Sao chép văn bản',
  'rich-editor.history-copied': 'Đã sao chép văn bản.',
  'rich-editor.history-copy-failed': 'Không sao chép được văn bản. Hãy chọn và tự sao chép.',
  'rich-editor.history-restore': 'Khôi phục phiên bản này',
  'rich-editor.history-restoring': 'Đang khôi phục…',
  'rich-editor.history-not-kept':
    'Không lưu được phiên bản hiện tại trước, nên chưa có gì được khôi phục. Hãy thử lại.',
  'rich-editor.history-restore-failed': 'Không khôi phục được phiên bản này.',
} satisfies Partial<Record<keyof typeof EN, string>>;
