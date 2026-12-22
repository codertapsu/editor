import type { EditorTemplate } from '@codertapsu/editor-react';
import type { JSONContent } from '@tiptap/core';

import type { Language } from './settings';

const text = (value: string, bold = false): JSONContent =>
  bold ? { type: 'text', text: value, marks: [{ type: 'bold' }] } : { type: 'text', text: value };
const paragraph = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
const heading = (level: 2 | 3, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});
const bullets = (...items: string[]): JSONContent => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [paragraph(text(item))] })),
});
const todos = (...items: string[]): JSONContent => ({
  type: 'taskList',
  content: items.map((item) => ({ type: 'taskItem', attrs: { checked: false }, content: [paragraph(text(item))] })),
});
/** A table with its header row, and one empty row to fill in. */
const table = (...headers: string[]): JSONContent => ({
  type: 'table',
  content: [
    {
      type: 'tableRow',
      content: headers.map((header) => ({ type: 'tableHeader', content: [paragraph(text(header))] })),
    },
    { type: 'tableRow', content: headers.map(() => ({ type: 'tableCell', content: [paragraph()] })) },
  ],
});
/** Steps, a schema-2 block: a surface that writes schema 1 gets them lowered, in the preview too. */
const steps = (...items: [title: string, about: string][]): JSONContent => ({
  type: 'steps',
  content: items.map(([title, about]) => ({
    type: 'step',
    content: [{ type: 'stepTitle', content: [text(title)] }, paragraph(text(about))],
  })),
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

/** What each template says, in each of the playground's languages. */
const WORDS = {
  en: {
    meeting: {
      name: 'Meeting notes',
      description: 'Agenda, decisions and action items',
      content: doc(
        heading(2, 'Meeting notes'),
        paragraph(text('Attendees: ', true)),
        heading(3, 'Agenda'),
        bullets('Where we are', 'What comes next'),
        heading(3, 'Decisions'),
        table('Topic', 'Decision', 'Owner'),
        heading(3, 'Action items'),
        todos('Share these notes with everyone', 'Set the next meeting'),
      ),
    },
    week: {
      name: 'Weekly plan',
      description: "A goal, the week's steps and a to-do list",
      content: doc(
        heading(2, 'Weekly plan'),
        {
          type: 'callout',
          attrs: { variant: 'info', emoji: '🎯' },
          content: [paragraph(text("The week's goal, in one sentence."))],
        },
        steps(
          ['Monday: plan', 'Pick the three things that matter most.'],
          ['Midweek: check', 'See what is running late.'],
          ['Friday: look back', 'Write down what you learned.'],
        ),
        heading(3, 'To do'),
        todos("Read last week's notes", 'Share out the work'),
      ),
    },
    bug: {
      name: 'Bug report',
      description: 'What happened, how to make it happen again, and where',
      // Written in Markdown, with a person's chip as Markdown writes one.
      content: [
        '## Bug report',
        'For [Mai Võ](user:mai) to look at.',
        '### What happened',
        '### What should have happened',
        '### Steps to reproduce',
        '1. Where you started\n2. What you did\n3. What you saw',
        '### Where',
        '| Device | Browser | Version |\n| --- | --- | --- |\n|  |  |  |',
      ].join('\n\n'),
    },
  },
  vi: {
    meeting: {
      name: 'Biên bản họp',
      description: 'Chương trình, quyết định và việc cần làm',
      content: doc(
        heading(2, 'Biên bản họp'),
        paragraph(text('Người tham dự: ', true)),
        heading(3, 'Chương trình'),
        bullets('Tình hình hiện tại', 'Bước tiếp theo'),
        heading(3, 'Quyết định'),
        table('Chủ đề', 'Quyết định', 'Người phụ trách'),
        heading(3, 'Việc cần làm'),
        todos('Gửi biên bản cho mọi người', 'Hẹn buổi họp tiếp theo'),
      ),
    },
    week: {
      name: 'Kế hoạch tuần',
      description: 'Mục tiêu, các bước trong tuần và việc cần làm',
      content: doc(
        heading(2, 'Kế hoạch tuần'),
        {
          type: 'callout',
          attrs: { variant: 'info', emoji: '🎯' },
          content: [paragraph(text('Mục tiêu của tuần, trong một câu.'))],
        },
        steps(
          ['Thứ Hai: lên kế hoạch', 'Chọn ba việc quan trọng nhất.'],
          ['Giữa tuần: kiểm tra', 'Xem việc nào đang chậm.'],
          ['Thứ Sáu: nhìn lại', 'Ghi lại những điều đã học được.'],
        ),
        heading(3, 'Việc cần làm'),
        todos('Đọc lại ghi chú tuần trước', 'Chia việc cho cả nhóm'),
      ),
    },
    bug: {
      name: 'Báo cáo lỗi',
      description: 'Chuyện gì đã xảy ra, cách lặp lại lỗi và ở đâu',
      content: [
        '## Báo cáo lỗi',
        'Nhờ [Mai Võ](user:mai) xem giúp.',
        '### Chuyện gì đã xảy ra',
        '### Lẽ ra phải thế nào',
        '### Các bước để lặp lại lỗi',
        '1. Bắt đầu từ đâu\n2. Đã làm gì\n3. Thấy gì',
        '### Ở đâu',
        '| Thiết bị | Trình duyệt | Phiên bản |\n| --- | --- | --- |\n|  |  |  |',
      ].join('\n\n'),
    },
  },
} satisfies Record<Language, Record<string, Omit<EditorTemplate, 'id'>>>;

/**
 * The playground's made-up templates, in `language`: meeting notes and a weekly plan as documents (the
 * plan with steps, which a surface writing schema 1 gets lowered), and a bug report in Markdown, with a
 * made-up person's chip. Each call makes them anew, as a server's answer would be.
 */
export function templatesIn(language: Language): EditorTemplate[] {
  const words = WORDS[language];
  return [
    { id: 'meeting-notes', ...structuredClone(words.meeting) },
    { id: 'weekly-plan', ...structuredClone(words.week) },
    { id: 'bug-report', ...words.bug },
  ];
}
