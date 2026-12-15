// Core's and render's types as CommonJS resolves them (the `require`
// condition): a server that compiles to CommonJS.
import { SCHEMA_VERSION, contentToDoc, docToHtml, type ZdocEnvelope } from '@codertapsu/editor-core';
import { readYDoc, seedYDoc } from '@codertapsu/editor-core/collab';
import { ENGLISH_TEXTS, renderRichContent, type RichContentTexts } from '@codertapsu/editor-render';
import { highlightRanges, type TokenRange } from '@codertapsu/editor-render/code-highlighter';
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';

const texts: RichContentTexts = ENGLISH_TEXTS;
const { doc } = contentToDoc('Hello');
const html: string = docToHtml(doc);
const display: string = renderRichContent(doc, texts);
const ranges: TokenRange[] = highlightRanges('typescript', 'const x = 1;');
const envelope: ZdocEnvelope | null = null;

export = { SCHEMA_VERSION, display, enhanceRichContent, envelope, html, ranges, readYDoc, seedYDoc };
