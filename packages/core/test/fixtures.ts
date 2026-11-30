// Builders for the shapes Yoopta (and the old server write-through) store, and
// one rich document that touches every node the converter produces.

export interface BlockSpec {
  id?: string;
  type: string;
  value: unknown[];
  depth?: number;
  align?: string;
  order?: number;
}

export function yoopta(blocks: BlockSpec[]): Record<string, unknown> {
  return Object.fromEntries(
    blocks.map((block, index) => {
      const id = block.id ?? `b${index}`;
      const meta = {
        order: block.order ?? index,
        depth: block.depth ?? 0,
        ...(block.align ? { align: block.align } : {}),
      };
      return [id, { id, type: block.type, value: block.value, meta }];
    }),
  );
}

export const el = (type: string, children: unknown[], props?: Record<string, unknown>) => ({
  id: `${type}-id`,
  type,
  children,
  ...(props ? { props } : {}),
});

export const text = (value: string, marks: Record<string, unknown> = {}) => ({
  text: value,
  ...marks,
});

export const mention = (id: string, name: string) =>
  el('mention', [text('')], { id, name, avatar: '', type: 'user', nodeType: 'inlineVoid' });

/** Yoopta's HTML for a value: visible markup plus the value as an escaped JSON blob. */
export function yooptaHtml(value: Record<string, unknown>, visible = '<p>…</p>'): string {
  const blob = JSON.stringify({ blocks: Object.values(value) })
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<body id="yoopta-clipboard" data-editor-id="e1" data-yoopta-json="${blob}">${visible}</body>`;
}

/** Every block type and inline the converter produces, with Vietnamese text. */
export const RICH: BlockSpec[] = [
  { type: 'HeadingOne', value: [el('heading-one', [text('Kế hoạch tuần')])] },
  { type: 'HeadingTwo', value: [el('heading-two', [text('Việc chính')])] },
  { type: 'HeadingThree', value: [el('heading-three', [text('Chi tiết')])] },
  {
    type: 'Paragraph',
    align: 'center',
    value: [
      el('paragraph', [
        text('Gửi '),
        mention('u-1', 'Nguyễn Văn An'),
        text(' bản '),
        text('nháp', { bold: true, italic: true }),
        text(' trước '),
        text('thứ Sáu', { underline: true }),
        text(', '),
        text('bỏ', { strike: true }),
        text(' chạy '),
        text('npm test', { code: true }),
        text(' và '),
        text('đánh dấu', { highlight: { color: '#ff0000', backgroundColor: '#ffff00' } }),
        text('.\nDòng hai, xem '),
        el('link', [text('tài liệu')], { url: 'https://docs.example/a?b=1&c=2' }),
        text('.'),
      ]),
    ],
  },
  { type: 'Paragraph', depth: 1, value: [el('paragraph', [text('Thụt vào một bậc')])] },
  { type: 'BulletedList', value: [el('bulleted-list', [text('Một')])] },
  { type: 'BulletedList', depth: 1, value: [el('bulleted-list', [text('Một chấm một')])] },
  { type: 'NumberedList', value: [el('numbered-list', [text('Bước đầu')])] },
  { type: 'NumberedList', value: [el('numbered-list', [text('Bước sau')])] },
  { type: 'TodoList', value: [el('todo-list', [text('Viết báo cáo')], { checked: true })] },
  {
    type: 'TodoList',
    depth: 1,
    value: [el('todo-list', [text('Gửi '), mention('u-2', 'Trần Thị Bình')], { checked: false })],
  },
  {
    type: 'Code',
    value: [el('code', [text('const a = 1;\nconsole.log(a);')], { language: 'javascript' })],
  },
  {
    type: 'Table',
    value: [
      el(
        'table',
        [
          el('table-row', [
            el('table-data-cell', [text('Tên')], { width: 120 }),
            el('table-data-cell', [text('Trạng thái')], { width: 80 }),
          ]),
          el('table-row', [el('table-data-cell', [text('Báo cáo')], { colspan: 2 })]),
        ],
        { headerRow: true },
      ),
    ],
  },
  {
    type: 'Callout',
    value: [el('callout', [text('Lưu ý: hạn chót thứ Sáu')], { theme: 'warning' })],
  },
  { type: 'Blockquote', value: [el('blockquote', [text('Trích dẫn')])] },
  { type: 'Divider', value: [el('divider', [text('')])] },
  {
    type: 'Accordion',
    value: [
      el('accordion-list', [
        el(
          'accordion-list-item',
          [
            el('accordion-list-item-heading', [text('Câu hỏi')]),
            el('accordion-list-item-content', [text('Câu trả lời')]),
          ],
          { isExpanded: true },
        ),
      ]),
    ],
  },
  {
    type: 'Image',
    value: [
      el('image', [text('')], {
        src: 'https://cdn.zira.app/i.png',
        alt: 'biểu đồ',
        fit: 'cover',
        sizes: { width: 400, height: 300 },
      }),
    ],
  },
  {
    type: 'Video',
    value: [
      el('video', [text('')], {
        src: 'https://cdn.zira.app/v.mp4',
        sizes: { width: 640, height: 360 },
      }),
    ],
  },
  {
    type: 'Embed',
    value: [
      el('embed', [text('')], {
        provider: { type: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' },
      }),
    ],
  },
  {
    type: 'File',
    value: [
      el('file', [text('')], {
        src: 'https://cdn.zira.app/f.pdf',
        name: 'Báo cáo.pdf',
        size: 2048,
        format: 'pdf',
      }),
    ],
  },
];
