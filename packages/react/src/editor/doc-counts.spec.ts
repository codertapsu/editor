import { createSchemaExtensions, docStats, getEditorSchema, textStats } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import { docCounts } from './doc-counts.js';

// The counting is editor-core's: this spy only tells which text is counted. docStats counts through
// its own textStats, so it stays the reference the counts are checked against.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, textStats: vi.fn(core.textStats) };
});

const counted = () => vi.mocked(textStats).mock.calls.length;

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: (string | JSONContent)[]): JSONContent =>
  content.length === 0
    ? { type: 'paragraph' }
    : { type: 'paragraph', content: content.map((part) => (typeof part === 'string' ? text(part) : part)) };
const mention = (label: string): JSONContent => ({ type: 'mention', attrs: { id: 'u1', label } });
const chip = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});
const hardBreak: JSONContent = { type: 'hardBreak' };
const image = (alt: string): JSONContent => ({ type: 'image', attrs: { src: 'https://example.com/a.png', alt } });
const cell = (type: 'tableCell' | 'tableHeader', ...content: JSONContent[]): JSONContent => ({ type, content });
const words = (count: number) => Array.from({ length: count }, (_, index) => `từ${index}`).join(' ');

/** A note with something of every kind a note holds, and its text at the edges of what counts. */
const RICH: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [text('Ghi chú họp nhóm')] },
    p('  Xin chào ', mention('Lan Anh'), ', hẹn gặp lúc 3.14 nhé  '),
    p('Dòng một', hardBreak, 'dòng hai', hardBreak),
    p(),
    p('   '),
    p(mention('')),
    p(
      'Hỏi ',
      chip('task', 't-1', 'Sửa bản dựng'),
      ' trong ',
      chip('note', 'n-1', ''),
      ' trước ',
      chip('date', '2026-12-25', ''),
      ' với ',
      chip('team', 'g-1', 'Thiết kế'),
    ),
    p('Tiếng Việt gõ rời dấu'.normalize('NFD')),
    p('Chúc mừng 👍🏽 👨‍👩‍👧 🇻🇳 xong — “được” 1,000 lần'),
    p('中文字符测试，还有一句。'),
    { type: 'codeBlock', attrs: { language: 'js' }, content: [text('const a = 1;\n\n  return a;  ')] },
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [p('một')] },
        {
          type: 'listItem',
          content: [p('hai'), { type: 'bulletList', content: [{ type: 'listItem', content: [p('hai chấm một')] }] }],
        },
      ],
    },
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('việc đã xong')] }] },
    {
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', p('Tên')), cell('tableHeader', p('Giá trị'))] },
        { type: 'tableRow', content: [cell('tableCell', p('1,000')), cell('tableCell', p())] },
      ],
    },
    {
      type: 'details',
      attrs: { open: false },
      content: [
        { type: 'detailsSummary', content: [text('Phần đóng')] },
        { type: 'detailsContent', content: [p('nội dung ẩn')] },
      ],
    },
    {
      type: 'tabs',
      content: [
        { type: 'tab', content: [{ type: 'tabTitle', content: [text('Thẻ một')] }, p('nội dung thẻ một')] },
        { type: 'tab', content: [{ type: 'tabTitle', content: [text('Thẻ hai')] }, p('nội dung ẩn của thẻ hai')] },
      ],
    },
    {
      type: 'steps',
      content: [{ type: 'step', content: [{ type: 'stepTitle', content: [text('Bước một')] }, p('làm việc này')] }],
    },
    { type: 'carousel', content: [image('slide một'), p('chú thích slide'), image('slide hai')] },
    image('một bức ảnh'),
    { type: 'callout', content: [p('Lưu ý quan trọng')] },
    { type: 'blockquote', content: [p('trích dẫn')] },
    { type: 'horizontalRule' },
    p(words(450)),
  ],
};

describe('docCounts', () => {
  afterEach(() => {
    vi.mocked(textStats).mockClear();
  });

  it("counts a note as editor-core's docStats does, whatever it holds", () => {
    const doc = getEditorSchema().nodeFromJSON(RICH);
    doc.check();

    for (const locale of ['en', 'vi']) {
      const stats = docCounts(doc, locale);
      expect(stats).toEqual(docStats(doc, locale));
      // Spread over three minutes of reading, and with a line break between every two lines.
      expect(stats.readingMinutes).toBe(3);
    }
    expect(docCounts(doc, 'vi')).toBe(docCounts(doc, 'vi'));
  });

  it('counts an empty note, and one line, as docStats does', () => {
    const schema = getEditorSchema();
    for (const json of [
      { type: 'doc', content: [p()] },
      { type: 'doc', content: [p('   '), image('only a picture')] },
      { type: 'doc', content: [p(' Một ')] },
    ]) {
      const doc = schema.nodeFromJSON(json);
      expect(docCounts(doc, 'vi')).toEqual(docStats(doc, 'vi'));
    }
  });

  it('counts again only the text blocks a change made anew, never the whole note', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: {
        type: 'doc',
        content: [
          ...Array.from({ length: 40 }, (_, index) => p(`Đoạn ${index} có vài chữ`)),
          {
            type: 'table',
            content: [{ type: 'tableRow', content: [cell('tableCell', p('ô một')), cell('tableCell', p('ô hai'))] }],
          },
        ],
      },
    });
    try {
      const first = docCounts(editor.state.doc, 'vi');
      // Every line once, as the note opens.
      expect(counted()).toBe(42);
      expect(first).toEqual(docStats(editor.state.doc, 'vi'));

      // Typing in one paragraph: that one again, and nothing else.
      editor.commands.insertContentAt(editor.state.doc.child(0).nodeSize - 1, ' nữa');
      expect(docCounts(editor.state.doc, 'vi').words).toBe(first.words + 1);
      expect(counted()).toBe(43);

      // In a table cell: that cell's paragraph, not the table's other cells.
      editor.commands.insertContentAt(findText(editor, 'ô hai') + 'ô hai'.length, '!');
      expect(docCounts(editor.state.doc, 'vi')).toEqual(docStats(editor.state.doc, 'vi'));
      expect(counted()).toBe(44);

      // A paragraph taken out: what is left was counted already.
      editor.commands.deleteRange({ from: 0, to: editor.state.doc.child(0).nodeSize });
      expect(docCounts(editor.state.doc, 'vi')).toEqual(docStats(editor.state.doc, 'vi'));
      expect(counted()).toBe(44);

      // The same note asked for again, as the host and the status line both ask: counted once.
      docCounts(editor.state.doc, 'vi');
      expect(counted()).toBe(44);

      // Another language counts the words again, line by line.
      docCounts(editor.state.doc, 'en');
      expect(counted()).toBe(44 + 41);
    } finally {
      editor.destroy();
    }
  });
});

/** Where `value` starts in the editor's document. */
function findText(editor: Editor, value: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    const index = node.isText ? (node.text ?? '').indexOf(value) : -1;
    if (found === -1 && index !== -1) {
      found = pos + index;
    }

    return found === -1;
  });

  return found;
}
