import type { EN } from './en.js';

/**
 * The template sheets' own words in Vietnamese, by key: those only their
 * chunk asks for (mobile/template-sheet.tsx: the list on its way, empty or
 * failed, a template that holds nothing to put in, and keeping, naming and
 * deleting one of the person's own), each with en.ts's placeholders. The sheet adds them to the editor's as its code loads
 * (addEditorWords), so they are no part of the editor's first load. The
 * entries in "+", "/" and More options, the sheet's title, which "+" shows as its entry's
 * name, and the notice that says the sheet cannot load are said by the
 * first load: they stay in vi.ts.
 */
export const TEMPLATES_VI = {
  'rich-editor.template-loading': 'Đang tải các mẫu…',
  'rich-editor.template-empty': 'Chưa có mẫu nào.',
  'rich-editor.template-failed': 'Không tải được các mẫu.',
  'rich-editor.template-unusable': 'Không dùng được mẫu này.',
  'rich-editor.template-opening': 'Đang tải mẫu…',
  'rich-editor.template-not-opened': 'Không tải được mẫu này.',
  'rich-editor.template-empty-hint': 'Trong "Tuỳ chọn khác" có "Lưu làm mẫu".',
  'rich-editor.template-own': 'Của bạn',
  'rich-editor.template-others': 'Có sẵn',
  'rich-editor.template-name': 'Tên mẫu',
  'rich-editor.template-save-hint':
    'Chỉ mình bạn thấy. Người được nhắc đến chỉ còn là tên, việc cần làm trở về chưa xong.',
  'rich-editor.template-saved': 'Đã lưu làm mẫu.',
  'rich-editor.template-full': 'Bạn đã có đủ số mẫu có thể giữ. Hãy xóa bớt một mẫu trước.',
  'rich-editor.template-too-long': 'Ghi chú này quá dài để làm mẫu.',
  'rich-editor.template-not-saved': 'Không lưu được mẫu. Hãy kiểm tra kết nối rồi thử lại.',
  'rich-editor.template-rename': 'Đổi tên',
  'rich-editor.template-cancel': 'Hủy',
  'rich-editor.template-not-renamed': 'Không đổi được tên mẫu. Hãy thử lại.',
  'rich-editor.template-delete-ask': 'Xóa mẫu này?',
  'rich-editor.template-deleted': 'Đã xóa mẫu.',
  'rich-editor.template-not-deleted': 'Không xóa được mẫu. Hãy thử lại.',
} satisfies Partial<Record<keyof typeof EN, string>>;
