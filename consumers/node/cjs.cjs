// The CommonJS build of core and render, as a server that compiles to
// CommonJS loads it: through require, with the same results as the ES build.
const assert = require('node:assert/strict');

const {
  SCHEMA_VERSION,
  contentToDoc,
  docMentions,
  docStats,
  docTodos,
  docToHtml,
  docToText,
  findAll,
  foldText,
  formatDateLabel,
  isIsoDate,
  isOverdue,
  parseDateQuery,
  textStats,
} = require('@codertapsu/editor-core');
const { readYDoc, seedYDoc } = require('@codertapsu/editor-core/collab');
const { docToMarkdown, markdownToDoc } = require('@codertapsu/editor-core/markdown');
const { ENGLISH_TEXTS, renderRichContent } = require('@codertapsu/editor-render');
const { highlightRanges } = require('@codertapsu/editor-render/code-highlighter');
const { enhanceRichContent } = require('@codertapsu/editor-render/interactive');
const { openImageViewer } = require('@codertapsu/editor-render/image-viewer');
const Y = require('yjs');

const sample = require('./sample.json');

assert.equal(require.resolve('@codertapsu/editor-core').includes('/dist/cjs/'), true);
assert.equal(typeof SCHEMA_VERSION, 'number');
const { doc } = contentToDoc(sample);
assert.equal(docToText(doc), 'Ghi chú\nXin chào thế giới\nMột\nconst x: number = 1;');
assert.match(docToHtml(doc), /<strong>thế giới<\/strong>/);
assert.match(renderRichContent(sample, ENGLISH_TEXTS), /<pre class="zdoc-code">/);
assert.equal(highlightRanges('typescript', 'const x = 1;')[0].className, 'hljs-keyword');
assert.equal(typeof enhanceRichContent, 'function');
openImageViewer([{ src: 'https://example.com/a.png' }], 0, { texts: ENGLISH_TEXTS }).close();

const markdown = docToMarkdown(doc);
assert.equal(require.resolve('@codertapsu/editor-core/markdown').includes('/dist/cjs/'), true);
assert.equal(docToMarkdown(markdownToDoc(markdown)), markdown);

const ydoc = new Y.Doc();
seedYDoc(ydoc, doc);
assert.equal(docToText(readYDoc(ydoc).doc), docToText(doc));

// The text kit, as the ES build gives it.
const now = new Date('2026-12-21T03:00:00Z');
const chip = (kind, id, label) => ({ type: 'mention', attrs: { id, label, kind } });
const task = {
  type: 'doc',
  content: [
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: false },
          content: [{ type: 'paragraph', content: [chip('user', 'u-1', 'An'), chip('date', '2026-12-25', 'Fri')] }],
        },
      ],
    },
  ],
};
assert.equal(textStats('Xin chào thế giới').words, 4);
assert.equal(docStats(doc).words, 11);
assert.equal(foldText('ĐI ĐÂU').folded, 'di dau');
assert.deepEqual(findAll('Đi đi', 'di'), [
  { from: 0, to: 2 },
  { from: 3, to: 5 },
]);
assert.equal(parseDateQuery('today', { locale: 'en', now, timeZone: 'UTC' })[0].iso, '2026-12-21');
assert.equal(formatDateLabel('2026-12-22', { locale: 'vi', now, timeZone: 'UTC' }), 'Ngày mai');
assert.equal(isOverdue('2026-12-21', now, { timeZone: 'UTC' }), false);
assert.equal(isIsoDate('2028-02-29'), true);
assert.equal(docMentions(task).length, 2);
assert.deepEqual(docTodos(task)[0].dates, ['2026-12-25']);
assert.deepEqual(docMentions(markdownToDoc(docToMarkdown(task), { chips: () => true })), docMentions(task));

console.log('cjs: core, its Markdown and render through require');
