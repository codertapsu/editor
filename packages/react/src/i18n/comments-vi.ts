import type { EN } from './en.js';

/**
 * The words of the comments on a text's passages in Vietnamese, by key: those
 * only their chunk asks for (comments-chunk.ts). The code that loads the
 * chunk (use-comments.tsx, comments.ts) adds them to the editor's as it comes
 * (addEditorWords), so they are no part of the editor's first load.
 */
export const COMMENTS_VI = {
  'rich-editor.comments-close': 'Đóng bình luận',
  'rich-editor.comments-loading': 'Đang tải bình luận…',
  'rich-editor.comments-failed': 'Không tải được bình luận.',
  'rich-editor.comments-retry': 'Thử lại',
  'rich-editor.comments-empty': 'Chưa có bình luận nào. Hãy chọn một đoạn chữ để bình luận.',
  'rich-editor.comments-resolved': 'Đã xong ({{ count }})',
  'rich-editor.comment-show': 'Xem trong bài',
  'rich-editor.comment-gone': 'Đoạn chữ này không còn trong bài.',
  'rich-editor.comment-more': '{{ count }} câu trả lời nữa',
  'rich-editor.comment-write': 'Viết bình luận',
  'rich-editor.comment-reply': 'Trả lời',
  'rich-editor.comment-reply-field': 'Viết câu trả lời',
  'rich-editor.comment-send': 'Gửi',
  'rich-editor.comment-sending': 'Đang gửi…',
  'rich-editor.comment-save': 'Lưu',
  'rich-editor.comment-cancel': 'Hủy',
  'rich-editor.comment-edit': 'Sửa',
  'rich-editor.comment-edit-field': 'Sửa bình luận',
  'rich-editor.comment-edited': 'đã sửa',
  'rich-editor.comment-delete': 'Xóa',
  'rich-editor.comment-delete-ask': 'Xóa bình luận này?',
  'rich-editor.comment-thread-delete-ask': 'Xóa bình luận này và các câu trả lời?',
  'rich-editor.comment-keep': 'Giữ lại',
  'rich-editor.comment-resolve': 'Đã xong',
  'rich-editor.comment-reopen': 'Mở lại',
  'rich-editor.comment-somebody': 'Người không còn ở đây',
  'rich-editor.comment-uploading': 'Hãy đợi tệp tải lên xong.',
  'rich-editor.comment-failed': 'Không thực hiện được. Hãy kiểm tra kết nối rồi thử lại.',
  'rich-editor.comment-not-allowed': 'Bạn không còn quyền bình luận ở đây.',
  'rich-editor.comment-full': 'Đã đủ số bình luận tối đa. Hãy xóa bớt để thêm bình luận mới.',
  'rich-editor.comment-too-long': 'Bình luận quá dài. Hãy rút gọn lại.',
} satisfies Partial<Record<keyof typeof EN, string>>;
