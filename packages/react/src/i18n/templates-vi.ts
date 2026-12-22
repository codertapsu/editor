import type { EN } from './en.js';

/**
 * The template sheet's own words in Vietnamese, by key: those only its
 * chunk asks for (mobile/template-sheet.tsx: the list on its way, empty or
 * failed, and a template that holds nothing to put in), each with en.ts's
 * placeholders. The sheet adds them to the editor's as its code loads
 * (addEditorWords), so they are no part of the editor's first load. The
 * entries in "+" and "/", the sheet's title, which "+" shows as its entry's
 * name, and the notice that says the sheet cannot load are said by the
 * first load: they stay in vi.ts.
 */
export const TEMPLATES_VI = {
  'rich-editor.template-loading': 'Đang tải các mẫu…',
  'rich-editor.template-empty': 'Chưa có mẫu nào.',
  'rich-editor.template-failed': 'Không tải được các mẫu.',
  'rich-editor.template-unusable': 'Không dùng được mẫu này.',
} satisfies Partial<Record<keyof typeof EN, string>>;
