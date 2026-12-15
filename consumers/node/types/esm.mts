// Every entry's types as an ES module resolves them (the `import` condition).
import { SCHEMA_VERSION, contentToDoc, type ContentConversion, type ZdocEnvelope } from '@codertapsu/editor-core';
import { readYDoc, type ReadYDoc } from '@codertapsu/editor-core/collab';
import { ENGLISH_TEXTS, renderRichContent, type RichContentTexts } from '@codertapsu/editor-render';
import { highlightCodeBlocks, type TokenRange } from '@codertapsu/editor-render/code-highlighter';
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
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
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import type { Doc } from 'yjs';

const texts: RichContentTexts = ENGLISH_TEXTS;
const html: string = renderRichContent('Hello', texts);
const conversion: ContentConversion = contentToDoc(html);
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
const unwire: () => void = enhanceRichContent(document.body, texts);
const highlighted: Promise<void> = highlightCodeBlocks(document.body);

export type { TokenRange, ZdocEnvelope };
export { RichEditor, conversion, highlighted, host, mount, read, shared, shouting, unwire };
