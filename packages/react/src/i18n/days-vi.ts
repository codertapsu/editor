import type { EN } from './en.js';

/**
 * The day sheet's own words in Vietnamese, by key: those only its chunk
 * asks for (chip-flows.tsx: mobile/date-sheet.tsx and its calendar). The
 * code that loads the chunk (use-references.tsx) adds them to the editor's
 * as it comes (addEditorWords), so they are no part of the editor's first
 * load.
 */
export const DAYS_VI = {
  'rich-editor.date-next-week': 'Tuần sau',
  'rich-editor.date-other': 'Ngày khác',
  'rich-editor.month-previous': 'Tháng trước',
  'rich-editor.month-next': 'Tháng sau',
} satisfies Partial<Record<keyof typeof EN, string>>;
