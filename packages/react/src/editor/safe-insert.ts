import type { JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';

/**
 * Options for every programmatic insert: it never raises a content error.
 *
 * With enableContentCheck on, Tiptap reports invalid content handed to
 * insertContent as a content error, and with collaboration that report
 * disables the binding: the view would freeze while y-tiptap kept forcing it
 * onto the shared document, deleting what others type. Content the schema
 * cannot build is dropped instead.
 */
export const SAFE_INSERT = { errorOnInvalidContent: false } as const;

type Insert = string | JSONContent | JSONContent[];

const isEmptyText = (node: JSONContent): boolean => node.type === 'text' && !node.text;

/** Empty text nodes out, at every depth: ProseMirror refuses them, and a dictated line can come back empty. */
function withoutEmptyText(node: JSONContent): JSONContent {
  if (!node.content) {
    return node;
  }

  return { ...node, content: node.content.filter((child) => !isEmptyText(child)).map(withoutEmptyText) };
}

/**
 * The content to insert, made fit for the schema, or null when it cannot be:
 * then nothing is inserted and the caller hears 'refused'. Text always fits
 * (it is parsed); JSON loses its empty text nodes, then must build. Without
 * this, SAFE_INSERT would drop the whole insert for one empty line, quietly.
 */
export function insertableContent(content: Insert, schema: Schema): Insert | null {
  if (typeof content === 'string') {
    return content;
  }
  const nodes = (Array.isArray(content) ? content : [content])
    .filter((node) => !isEmptyText(node))
    .map(withoutEmptyText);
  if (nodes.length === 0) {
    return null;
  }
  try {
    for (const node of nodes) {
      schema.nodeFromJSON(node).check();
    }
  } catch {
    return null;
  }

  return Array.isArray(content) ? nodes : (nodes[0] ?? null);
}
