// The CommonJS build of core and render, as a server that compiles to
// CommonJS loads it: through require, with the same results as the ES build.
const assert = require('node:assert/strict');

const { SCHEMA_VERSION, contentToDoc, docToHtml, docToText } = require('@codertapsu/editor-core');
const { readYDoc, seedYDoc } = require('@codertapsu/editor-core/collab');
const { ENGLISH_TEXTS, renderRichContent } = require('@codertapsu/editor-render');
const { highlightRanges } = require('@codertapsu/editor-render/code-highlighter');
const { enhanceRichContent } = require('@codertapsu/editor-render/interactive');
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

const ydoc = new Y.Doc();
seedYDoc(ydoc, doc);
assert.equal(docToText(readYDoc(ydoc).doc), docToText(doc));

console.log('cjs: core and render through require');
