import type { docToMarkdown, markdownToDoc } from '@codertapsu/editor-core/markdown';

/**
 * editor-core's Markdown entry, `@codertapsu/editor-core/markdown`, as the
 * host lends it (EditorHost.markdown): what reads Markdown into a document,
 * and what writes a document as Markdown. Only its types are named here. The
 * editor never imports the entry, not even with import(): it needs marked,
 * an optional peer, and a bundler resolves every import of every chunk as it
 * builds, so an app without marked would no longer build.
 */
export interface EditorMarkdown {
  markdownToDoc: typeof markdownToDoc;
  docToMarkdown: typeof docToMarkdown;
}
