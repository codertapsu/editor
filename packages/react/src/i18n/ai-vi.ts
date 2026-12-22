import type { EN } from './en.js';

/**
 * AI help's own words in Vietnamese, by key: those only its sheet's chunk
 * asks for (mobile/ai-sheet.tsx), each with en.ts's placeholders. The sheet
 * adds them to the editor's as its code loads (addEditorWords), so they are
 * no part of the editor's first load. Its name, which its ✨ entries and the
 * sheet's frame show, the frame's line while the code loads and the notice
 * that says it cannot load are said by the first load, before the code is
 * in or when it never comes: they stay in vi.ts.
 */
export const AI_VI = {
  'rich-editor.ai-selection': 'Phần đã chọn: {{ length }} / {{ max }} ký tự',
  'rich-editor.ai-whole': 'Toàn bộ văn bản: {{ length }} / {{ max }} ký tự',
  'rich-editor.ai-hint': 'Chưa có gì được gửi đi cho đến khi bạn chọn một thao tác.',
  'rich-editor.ai-fix': 'Sửa chính tả và ngữ pháp',
  'rich-editor.ai-diacritics': 'Thêm dấu tiếng Việt',
  'rich-editor.ai-clearer': 'Viết rõ ràng hơn',
  'rich-editor.ai-shorter': 'Viết ngắn hơn',
  'rich-editor.ai-longer': 'Viết dài hơn',
  'rich-editor.ai-formal': 'Trang trọng hơn',
  'rich-editor.ai-friendly': 'Thân thiện hơn',
  'rich-editor.ai-translate': 'Dịch sang…',
  'rich-editor.ai-summarise': 'Tóm tắt',
  'rich-editor.ai-actions': 'Tìm việc cần làm',
  'rich-editor.ai-continue': 'Viết tiếp',
  'rich-editor.ai-translate-to': 'Dịch sang',
  'rich-editor.ai-blank': 'Không có chữ nào để gửi.',
  'rich-editor.ai-too-long':
    'Đoạn này dài {{ length }} ký tự, còn trợ lý AI chỉ nhận tối đa {{ max }} ký tự. Hãy chọn một phần rồi thử lại.',
  'rich-editor.ai-running': 'Đang viết…',
  'rich-editor.ai-cancel': 'Huỷ',
  'rich-editor.ai-answer': 'Câu trả lời',
  'rich-editor.ai-replace': 'Thay thế',
  'rich-editor.ai-insert-below': 'Chèn bên dưới',
  'rich-editor.ai-changed': 'Văn bản đã thay đổi trong lúc chờ, nên chỉ có thể chèn câu trả lời bên dưới.',
  'rich-editor.ai-would-lose':
    'Thay thế sẽ làm mất định dạng mà câu trả lời không giữ được, nên chỉ có thể chèn bên dưới.',
  'rich-editor.ai-table-in-table':
    'Không thể đặt bảng vào trong ô của bảng, nên chỉ có thể chèn câu trả lời bên dưới bảng.',
  'rich-editor.ai-cells': 'Không thể thay thế nhiều ô cùng lúc, nên chỉ có thể chèn câu trả lời bên dưới bảng.',
  'rich-editor.ai-busy': 'Trợ lý AI đang bận. Hãy thử lại sau.',
  'rich-editor.ai-busy-now': 'Trợ lý AI đang bận.',
  'rich-editor.ai-wait-moment': 'Bạn có thể thử lại sau giây lát.',
  'rich-editor.ai-wait-minutes': 'Bạn có thể thử lại sau {{ count }} phút.',
  'rich-editor.ai-wait-at': 'Bạn có thể thử lại lúc {{ time }}.',
  'rich-editor.ai-wait-on': 'Bạn có thể thử lại vào {{ time }}.',
  'rich-editor.ai-unavailable': 'Trợ lý AI tạm thời không hoạt động. Hãy thử lại.',
  'rich-editor.ai-off': 'Trợ lý AI không khả dụng ở đây.',
  'rich-editor.ai-failed': 'Trợ lý AI chưa trả lời được lần này. Hãy thử lại.',
  'rich-editor.ai-replaced': 'Đã thay thế văn bản.',
  'rich-editor.ai-inserted': 'Đã chèn văn bản.',
} satisfies Partial<Record<keyof typeof EN, string>>;
