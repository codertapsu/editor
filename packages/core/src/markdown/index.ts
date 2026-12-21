/**
 * `@codertapsu/editor-core/markdown`: Markdown read into a document, kept
 * apart from the main entry so that only an app that reads Markdown loads
 * marked.
 */
export { markdownToDoc, type MarkdownImportOptions } from './read.js';
