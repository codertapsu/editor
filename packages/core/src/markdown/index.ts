/**
 * `@codertapsu/editor-core/markdown`: Markdown in and out, kept apart from
 * the main entry so that only an app that reads or writes Markdown loads
 * marked.
 */
export { markdownToDoc, type MarkdownImportOptions } from './read.js';
export { docToMarkdown, type MarkdownExportOptions } from './write.js';
