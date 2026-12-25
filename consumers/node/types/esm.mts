// Every entry's types as an ES module resolves them (the `import` condition).
import {
  SCHEMA_VERSION,
  contentToDoc,
  docMentions,
  docStats,
  docTodos,
  findAll,
  foldText,
  formatDateLabel,
  isIsoDate,
  isOverdue,
  textStats,
  type ContentConversion,
  type DateOptions,
  type DocMention,
  type DocTodo,
  type FindOptions,
  type FoldedText,
  type TextMatch,
  type TextStats,
  type ZdocEnvelope,
} from '@codertapsu/editor-core';
import { readYDoc, type ReadYDoc } from '@codertapsu/editor-core/collab';
import { parseDateQuery, type DateCandidate } from '@codertapsu/editor-core/date-query';
import { docToMarkdown, markdownToDoc, type MarkdownImportOptions } from '@codertapsu/editor-core/markdown';
import { ENGLISH_TEXTS, renderRichContent, type RichContentTexts } from '@codertapsu/editor-render';
import { highlightCodeBlocks, type TokenRange } from '@codertapsu/editor-render/code-highlighter';
import { openImageViewer, type ImageViewer, type ViewerImage } from '@codertapsu/editor-render/image-viewer';
import { enhanceRichContent, type EnhanceRichContentOptions } from '@codertapsu/editor-render/interactive';
import { printRichContent, type PrintOptions } from '@codertapsu/editor-render/print';
import {
  RichEditor,
  mountEditor,
  writeEditorValue,
  type CodeFormatResult,
  type CodeFormatter,
  type EditorHost,
  type MountedEditor,
  type RichEditorProps,
} from '@codertapsu/editor-react';
import { collaborationExtensions, type EditorCollaboration } from '@codertapsu/editor-react/collab';
import { mountComments, type CommentsProvider, type MountedComments } from '@codertapsu/editor-react/comments';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import type { Doc } from 'yjs';

const texts: RichContentTexts = ENGLISH_TEXTS;
const html: string = renderRichContent('Hello', texts);
const conversion: ContentConversion = contentToDoc(html);

// The text kit.
const stats: TextStats = textStats('Xin chào', 'vi');
const counted: TextStats = docStats(conversion.doc);
const folded: FoldedText = foldText('Việt');
const search: FindOptions = { matchAccents: false, matchCase: true };
const matches: TextMatch[] = findAll('Tiếng Việt', 'viet', search);
const reader: DateOptions = { locale: 'vi', now: new Date(), timeZone: 'Asia/Ho_Chi_Minh' };
const offered: DateCandidate[] = parseDateQuery('mai', reader);
const label: string = formatDateLabel('2026-12-25', reader);
const late: boolean = isOverdue('2026-12-20', reader.now, { timeZone: reader.timeZone });
const stored: unknown = '2026-12-25';
const day: string | null = isIsoDate(stored) ? stored : null;
const chips: DocMention[] = docMentions(conversion.doc);
const todos: DocTodo[] = docTodos(conversion.doc);
const kit = { chips, counted, day, folded, label, late, matches, offered, stats, todos };

// Markdown in and out.
const options: MarkdownImportOptions = { ceiling: SCHEMA_VERSION, chips: (chip: DocMention) => chip.kind === 'user' };
const markdown: string = docToMarkdown(markdownToDoc('# Hello', options));

const props: RichEditorProps = {
  defaultValue: html,
  onChange: (doc) => writeEditorValue(doc, SCHEMA_VERSION).length,
  placeholder: 'Write something',
};
const host: EditorHost = { codeFormatter: prettierFormatter };
const shouting: CodeFormatter = {
  canFormat: (language) => language === 'sql',
  format: async (code): Promise<CodeFormatResult> => ({ code: code.toUpperCase() }),
};
const mount = (element: HTMLElement): MountedEditor => mountEditor(element, props);
const read = (doc: Doc): ReadYDoc => readYDoc(doc);
const shared = (collaboration: EditorCollaboration) => collaborationExtensions(collaboration);
const wiring: EnhanceRichContentOptions = { viewerHistory: false };
const unwire: () => void = enhanceRichContent(document.body, texts, wiring);
const pictures: ViewerImage[] = [{ src: 'https://example.com/a.png', alt: null }];
const viewer: ImageViewer = openImageViewer(pictures, 0, { texts, history: false, opener: document.body });
const highlighted: Promise<void> = highlightCodeBlocks(document.body);

const commented = (provider: CommentsProvider): MountedComments =>
  mountComments(document.body, { provider, host, onCount: (open) => open.toFixed() });

export type { TokenRange, ZdocEnvelope };
export {
  RichEditor,
  commented,
  conversion,
  highlighted,
  host,
  kit,
  markdown,
  mount,
  read,
  shared,
  shouting,
  unwire,
  viewer,
};

const paper: PrintOptions = { title: 'Weekly plan', viewClass: 'my-content' };
void ((stored: unknown): Promise<void> => printRichContent(stored, paper));
