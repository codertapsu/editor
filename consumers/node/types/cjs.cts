// Core's and render's types as CommonJS resolves them (the `require`
// condition): a server that compiles to CommonJS.
import {
  SCHEMA_VERSION,
  contentToDoc,
  docTodos,
  docToHtml,
  findAll,
  textStats,
  type DocTodo,
  type TextMatch,
  type ZdocEnvelope,
} from '@codertapsu/editor-core';
import { readYDoc, seedYDoc } from '@codertapsu/editor-core/collab';
import { parseDateQuery, type DateCandidate } from '@codertapsu/editor-core/date-query';
import { docToMarkdown, markdownToDoc } from '@codertapsu/editor-core/markdown';
import { ENGLISH_TEXTS, renderRichContent, type RichContentTexts } from '@codertapsu/editor-render';
import { highlightRanges, type TokenRange } from '@codertapsu/editor-render/code-highlighter';
import { openImageViewer, type ImageViewer } from '@codertapsu/editor-render/image-viewer';
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
import { printRichContent, type PrintOptions } from '@codertapsu/editor-render/print';

const texts: RichContentTexts = ENGLISH_TEXTS;
const { doc } = contentToDoc('Hello');
const html: string = docToHtml(doc);
const markdown: string = docToMarkdown(markdownToDoc(docToMarkdown(doc), { chips: () => true }));
const display: string = renderRichContent(doc, texts);
const ranges: TokenRange[] = highlightRanges('typescript', 'const x = 1;');
const envelope: ZdocEnvelope | null = null;
const words: number = textStats('Xin chào').words;
const matches: TextMatch[] = findAll('Việt', 'viet');
const offered: DateCandidate[] = parseDateQuery('mai', { locale: 'vi', now: new Date() });
const todos: DocTodo[] = docTodos(doc);
const viewer: ImageViewer = openImageViewer([{ src: 'https://example.com/a.png' }], 0, { texts });

export = {
  SCHEMA_VERSION,
  display,
  enhanceRichContent,
  envelope,
  html,
  markdown,
  matches,
  offered,
  ranges,
  readYDoc,
  seedYDoc,
  todos,
  viewer,
  words,
};

const paper: PrintOptions = { title: 'Weekly plan', viewClass: 'my-content' };
void ((stored: unknown): Promise<void> => printRichContent(stored, paper));
