// The CommonJS build of core and render, as a server that compiles to
// CommonJS loads it: through require, with the same results as the ES build.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

const {
  SCHEMA_VERSION,
  chipAsText,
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
  textStats,
} = require('@codertapsu/editor-core');
const { readYDoc, seedYDoc } = require('@codertapsu/editor-core/collab');
const { docToMarkdown, markdownToDoc } = require('@codertapsu/editor-core/markdown');
const { parseDateQuery } = require('@codertapsu/editor-core/date-query');
const { ENGLISH_TEXTS, renderRichContent } = require('@codertapsu/editor-render');
const { highlightRanges } = require('@codertapsu/editor-render/code-highlighter');
const { findPassage, keepPassage } = require('@codertapsu/editor-render/comments');
const { enhanceRichContent } = require('@codertapsu/editor-render/interactive');
const { openImageViewer } = require('@codertapsu/editor-render/image-viewer');
const { printRichContent } = require('@codertapsu/editor-render/print');
const Y = require('yjs');

const sample = require('./sample.json');

/** The files a CommonJS module loads as it runs, as installed: itself and what it requires, in turn. */
function requiresUpFront(entry) {
  const requires = /\brequire\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;
  const files = new Set();
  const visit = (file) => {
    if (files.has(file)) {
      return;
    }
    files.add(file);
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(requires)) {
      visit(resolve(dirname(file), specifier));
    }
  };
  visit(entry);

  return files;
}

/** The CommonJS build, on Windows too. */
const IN_CJS = /[\\/]dist[\\/]cjs[\\/]/;

assert.match(require.resolve('@codertapsu/editor-core'), IN_CJS);
assert.equal(typeof SCHEMA_VERSION, 'number');
const { doc } = contentToDoc(sample);
assert.equal(docToText(doc), 'Ghi chú\nXin chào thế giới\nMột\nconst x: number = 1;');
assert.match(docToHtml(doc), /<strong>thế giới<\/strong>/);
assert.match(renderRichContent(sample, ENGLISH_TEXTS), /<pre class="zdoc-code">/);
assert.equal(highlightRanges('typescript', 'const x = 1;')[0].className, 'hljs-keyword');
assert.equal(typeof enhanceRichContent, 'function');
openImageViewer([{ src: 'https://example.com/a.png' }], 0, { texts: ENGLISH_TEXTS }).close();
assert.equal(typeof printRichContent, 'function');
assert.deepEqual(findPassage('Xin chào thế giới', keepPassage('Xin chào', 4, 8)), { start: 4, end: 8 });

const markdown = docToMarkdown(doc);
assert.match(require.resolve('@codertapsu/editor-core/markdown'), IN_CJS);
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
assert.match(require.resolve('@codertapsu/editor-core/date-query'), IN_CJS);
// Only in its own entry, so the main one never carries it.
assert.equal(require('@codertapsu/editor-core').parseDateQuery, undefined);
// Nor required by any module the main entry loads, even for a helper.
const mainLoads = requiresUpFront(require.resolve('@codertapsu/editor-core'));
assert.equal(
  [...mainLoads].some((file) => /[\\/]date-query\.js$/.test(file)),
  false,
);
// The walk reads requires: the date-query entry's reach the day math it shares with the main one.
const queryLoads = requiresUpFront(require.resolve('@codertapsu/editor-core/date-query'));
assert.equal(
  [...queryLoads].some((file) => /[\\/]dates\.js$/.test(file)),
  true,
);
assert.equal(parseDateQuery('today', { locale: 'en', now, timeZone: 'UTC' })[0].iso, '2026-12-21');
assert.equal(formatDateLabel('2026-12-22', { locale: 'vi', now, timeZone: 'UTC' }), 'Ngày mai');
assert.equal(isOverdue('2026-12-21', now, { timeZone: 'UTC' }), false);
assert.equal(isIsoDate('2028-02-29'), true);
assert.equal(chipAsText({ kind: 'user', id: 'u-1', label: '' }), '@u-1');
assert.equal(docMentions(task).length, 2);
assert.deepEqual(docTodos(task)[0].dates, ['2026-12-25']);
assert.deepEqual(docMentions(markdownToDoc(docToMarkdown(task), { chips: () => true })), docMentions(task));

console.log('cjs: core, its Markdown and render through require');
