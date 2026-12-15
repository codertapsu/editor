// Every entry as an ES module on Node, where there is no DOM: a server reads,
// converts and draws documents, and can import the editor (to render a page
// that loads it in the browser) without it reaching for `window`.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { SCHEMA_VERSION, contentToDoc, docToHtml, docToText } from '@codertapsu/editor-core';
import { readYDoc, seedYDoc } from '@codertapsu/editor-core/collab';
import { ENGLISH_TEXTS, renderRichContent, richContentTextsIn } from '@codertapsu/editor-render';
import { highlightRanges } from '@codertapsu/editor-render/code-highlighter';
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
import { RichEditor, mountEditor, writeEditorValue } from '@codertapsu/editor-react';
import { collaborationExtensions } from '@codertapsu/editor-react/collab';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import * as Y from 'yjs';

import sample from './sample.json' with { type: 'json' };

const TEXT = 'Ghi chú\nXin chào thế giới\nMột\nconst x: number = 1;';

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

assert.equal(writeEditorValue(doc, SCHEMA_VERSION), docToHtml(doc));
for (const entry of [enhanceRichContent, RichEditor, mountEditor, collaborationExtensions]) {
  assert.equal(typeof entry, 'function');
}

// Beautify's formatter, without Prettier: an optional peer this project leaves
// out. Its entry imports all the same, and says the formatter could not load.
assert.equal(existsSync('node_modules/prettier'), false);
assert.equal(prettierFormatter.canFormat('typescript'), true);
assert.equal(prettierFormatter.canFormat(''), false);
assert.deepEqual(await prettierFormatter.format('const x=1', 'typescript'), { failed: 'unavailable' });

console.log('esm: every entry imported; documents converted, drawn and shared without a DOM; no Prettier needed');
