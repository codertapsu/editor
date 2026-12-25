// Every entry as an ES module on Node, where there is no DOM: a server reads,
// converts and draws documents, and can import the editor (to render a page
// that loads it in the browser) without it reaching for `window`.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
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
} from '@codertapsu/editor-core';
import { readYDoc, seedYDoc } from '@codertapsu/editor-core/collab';
import { parseDateQuery } from '@codertapsu/editor-core/date-query';
import { docToMarkdown, markdownToDoc } from '@codertapsu/editor-core/markdown';
import { ENGLISH_TEXTS, renderRichContent, richContentTextsIn } from '@codertapsu/editor-render';
import { highlightRanges } from '@codertapsu/editor-render/code-highlighter';
import { commentMarks, findPassage, keepPassage } from '@codertapsu/editor-render/comments';
import { openImageViewer } from '@codertapsu/editor-render/image-viewer';
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
import { printRichContent } from '@codertapsu/editor-render/print';
import { RichEditor, mountEditor, writeEditorValue } from '@codertapsu/editor-react';
import { collaborationExtensions } from '@codertapsu/editor-react/collab';
import { mountComments } from '@codertapsu/editor-react/comments';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import * as Y from 'yjs';

import sample from './sample.json' with { type: 'json' };

const TEXT = 'Ghi chú\nXin chào thế giới\nMột\nconst x: number = 1;';

/** The files an ES module loads up front, as installed: itself and its static imports, in turn. */
function loadsUpFront(entry) {
  const statics =
    /(?:^|[\s;])(?:import|export)\s[^'";]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|(?:^|[\s;])import\s*['"](\.{1,2}\/[^'"]+)['"]/g;
  const files = new Set();
  const visit = (file) => {
    if (files.has(file)) {
      return;
    }
    files.add(file);
    for (const [, from, bare] of readFileSync(file, 'utf8').matchAll(statics)) {
      visit(resolve(dirname(file), from ?? bare));
    }
  };
  visit(entry);

  return files;
}

assert.equal(typeof SCHEMA_VERSION, 'number');
const { doc } = contentToDoc(sample);
assert.equal(docToText(doc), TEXT);
assert.match(docToHtml(doc), /^<div data-zdoc-schema="1"><h2>Ghi chú<\/h2><p>Xin chào <strong>thế giới<\/strong><\/p>/);

const display = renderRichContent(sample, ENGLISH_TEXTS);
assert.match(display, /<ul class="zdoc-list">/);
assert.match(display, /<pre class="zdoc-code"><code class="zdoc-lang-typescript">/);
assert.doesNotMatch(display, /style=/);
assert.equal(renderRichContent('Một dòng\nHai dòng', richContentTextsIn('vi')), '<p>Một dòng</p><p>Hai dòng</p>');
assert.deepEqual(highlightRanges('typescript', 'const x = 1;')[0], { from: 0, to: 5, className: 'hljs-keyword' });

const ydoc = new Y.Doc();
seedYDoc(ydoc, doc);
const read = readYDoc(ydoc);
assert.equal(read.repaired, false);
assert.equal(docToText(read.doc), TEXT);

// The text kit on a server: word counts, search, dates, and a document's chips and to-dos.
const now = new Date('2026-12-21T03:00:00Z');
const task = {
  type: 'doc',
  content: [
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: true },
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Gọi ' },
                { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } },
                { type: 'text', text: ' ' },
                { type: 'mention', attrs: { id: '2026-12-25', label: 'Thứ 6, 25/12', kind: 'date' } },
              ],
            },
          ],
        },
      ],
    },
  ],
};
assert.deepEqual(textStats('Xin chào thế giới', 'vi'), { words: 4, characters: 17, readingMinutes: 1 });
assert.deepEqual(docStats(doc), { words: 11, characters: 50, readingMinutes: 1 });
assert.equal(foldText('Tiếng Việt').folded, 'tieng viet');
assert.deepEqual(findAll('Tiếng Việt', 'viet'), [{ from: 6, to: 10 }]);
// Only in its own entry, so the main one never carries it.
assert.equal('parseDateQuery' in (await import('@codertapsu/editor-core')), false);
// Nor is it imported by any module the main entry loads, even for a helper: that would put the
// whole file in what an app loads first.
const mainLoads = loadsUpFront(fileURLToPath(import.meta.resolve('@codertapsu/editor-core')));
assert.equal(
  [...mainLoads].some((file) => /[\\/]date-query\.js$/.test(file)),
  false,
);
// The walk reads imports: the date-query entry's reach the day math it shares with the main one.
const queryLoads = loadsUpFront(fileURLToPath(import.meta.resolve('@codertapsu/editor-core/date-query')));
assert.equal(
  [...queryLoads].some((file) => /[\\/]dates\.js$/.test(file)),
  true,
);
assert.deepEqual(parseDateQuery('mai', { locale: 'vi', now, timeZone: 'Asia/Ho_Chi_Minh' }), [
  { iso: '2026-12-22', label: 'Ngày mai' },
]);
assert.equal(formatDateLabel('2026-12-25', { locale: 'en', now, timeZone: 'UTC' }), 'Fri 25 Dec');
assert.equal(isOverdue('2026-12-20', now, { timeZone: 'UTC' }), true);
assert.equal(isIsoDate('2026-02-30'), false);
assert.equal(chipAsText({ kind: 'task', id: 't-1', label: 'Gọi An' }), 'Gọi An');
assert.deepEqual(docMentions(task), [
  { kind: 'user', id: 'u-1', label: 'An' },
  { kind: 'date', id: '2026-12-25', label: 'Thứ 6, 25/12' },
]);
assert.deepEqual(docTodos(task), [
  { text: 'Gọi @An Thứ 6, 25/12', checked: true, dates: ['2026-12-25'], mentions: [docMentions(task)[0]] },
]);

const markdown = docToMarkdown(doc);
assert.match(markdown, /^## Ghi chú\n\nXin chào \*\*thế giới\*\*/);
assert.equal(docToText(markdownToDoc(markdown)), TEXT);
assert.equal(docToMarkdown(markdownToDoc(markdown)), markdown);
// Chips come back only where the host lets them in.
assert.deepEqual(docMentions(markdownToDoc(docToMarkdown(task))), []);
assert.deepEqual(docMentions(markdownToDoc(docToMarkdown(task), { chips: () => true })), docMentions(task));

assert.equal(writeEditorValue(doc, SCHEMA_VERSION), docToHtml(doc));
for (const entry of [
  enhanceRichContent,
  RichEditor,
  mountEditor,
  collaborationExtensions,
  mountComments,
  commentMarks,
]) {
  assert.equal(typeof entry, 'function');
}
// A commented passage, found again with no DOM.
assert.deepEqual(findPassage(`Hôm nay: ${TEXT}`, keepPassage(TEXT, 8, 11)), { start: 17, end: 20 });
// The picture viewer, with no DOM: nothing opens, and closing it does no harm.
openImageViewer([{ src: 'https://example.com/a.png', alt: 'A' }], 0, { texts: ENGLISH_TEXTS }).close();
assert.equal(typeof printRichContent, 'function');

// Beautify's formatter, without Prettier: an optional peer this project leaves
// out. Its entry imports all the same, and says the formatter could not load.
assert.equal(existsSync('node_modules/prettier'), false);
assert.equal(prettierFormatter.canFormat('typescript'), true);
assert.equal(prettierFormatter.canFormat(''), false);
assert.deepEqual(await prettierFormatter.format('const x=1', 'typescript'), { failed: 'unavailable' });

console.log(
  'esm: every entry imported; documents converted, drawn, counted, searched, shared and written as Markdown without a DOM; no Prettier needed',
);
