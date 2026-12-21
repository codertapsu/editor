import {
  type ContentConversion,
  contentToDoc,
  docMentionIds,
  docToHtml,
  docToText,
  lowerDoc,
  requiredSchema,
} from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';

/**
 * The editor's value contract, kept free of React.
 *
 * A form control holds an HTML string. Reading accepts every shape
 * editor-core reads: the editor's own HTML, Yoopta HTML (through its JSON
 * blob), plain HTML, plain text. Writing produces the editor-core dialect
 * (`<div data-zdoc-schema>`), which the read view reads, and which older
 * readers still parse as HTML.
 */

const parseHtml = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

/**
 * What a stored value holds (editor-core's contentToDoc): the document, and
 * the schema the value says it was written for, with whether that is newer
 * than this build's.
 */
export function readEditorContent(value: unknown): ContentConversion {
  return contentToDoc(value, { parseHtml: typeof DOMParser === 'undefined' ? undefined : parseHtml });
}

/** The document a stored value holds; an empty paragraph for an empty value. */
export function readEditorValue(value: unknown): JSONContent {
  return readEditorContent(value).doc;
}

/**
 * Whether a version stored as `stored` may replace the document: not when
 * it was written for a newer schema than this build's, which read it with
 * what it does not know left out, nor for one above `allowed`, the newest
 * the editor may write now, to which a restore would lower it. Such a
 * version is shown and copied, as a reader on an older schema takes the
 * note itself read-only.
 */
export function isRestorable(stored: Pick<ContentConversion, 'schema' | 'newer'>, allowed: number): boolean {
  return !stored.newer && (stored.schema === null || stored.schema <= allowed);
}

/**
 * The document as schema `allowed` can hold it: newer blocks in their older
 * form, newer settings left out (editor-core's lowerDoc), its words kept. A
 * document that needs no more than `allowed` comes back as it is.
 */
export function atSchema(doc: JSONContent, allowed: number): JSONContent {
  return requiredSchema(doc) > allowed ? lowerDoc(doc, allowed) : doc;
}

/**
 * Nodes that are content on their own, with no text: a comment holding only
 * an @mention, or only an image, is a real comment.
 */
const CONTENT_ATOMS = new Set(['mention', 'image', 'video', 'file', 'embed']);

/** True when the document holds no text and no content atom. */
export function isBlankDoc(doc: JSONContent): boolean {
  const pending: JSONContent[] = [doc];
  while (pending.length > 0) {
    const node = pending.pop() as JSONContent;
    if (node.type === 'text' ? Boolean(node.text?.trim()) : CONTENT_ATOMS.has(node.type ?? '')) {
      return false;
    }
    if (node.content) {
      pending.push(...node.content);
    }
  }

  return true;
}

/**
 * The value to store for a document: '' when it is blank, so a `required`
 * control sees an emptied composer as empty. Never
 * above `allowed` (the schema ceiling): whatever the editor holds, a comment
 * or a description is saved at what every client reading it can read.
 */
export function writeEditorValue(doc: JSONContent, allowed: number): string {
  return isBlankDoc(doc) ? '' : docToHtml(atSchema(doc, allowed));
}

/** One line per block, for comment `body` and search. */
export function editorPlainText(doc: JSONContent): string {
  return docToText(doc);
}

/** Ids of every @mention, in order, without repeats. */
export function editorMentionIds(doc: JSONContent): string[] {
  return docMentionIds(doc);
}
