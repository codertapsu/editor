import type { JSONContent } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
// yjs declares its types as ESM only, so the CommonJS build (module node16)
// rejects this import (TS1479) though yjs ships a CJS build that require()
// loads fine. A no-op for the ESM build.
// @ts-ignore TS1479
import * as Y from 'yjs';

import { toValidDoc } from '../convert/sanitize.js';
import { getEditorSchema } from '../schema/extensions.js';
import { requiredSchema } from '../schema/version.js';

/** The Y.XmlFragment the editor binds to (Tiptap's Collaboration `field`). */
export const ZDOC_FRAGMENT = 'zdoc';
/** A Y.Map the server owns: which schema the content was written for. */
export const ZMETA_MAP = 'zmeta';

/** The schema version a Y.Doc's content was written for, or null if not a zdoc Y.Doc. */
export function zdocSchemaOf(ydoc: Y.Doc): number | null {
  const schema = ydoc.getMap(ZMETA_MAP).get('schema');
  return typeof schema === 'number' && Number.isInteger(schema) ? schema : null;
}

/** True when the Y.Doc holds content in the zdoc fragment. */
export function hasZdoc(ydoc: Y.Doc): boolean {
  return ydoc.getXmlFragment(ZDOC_FRAGMENT).length > 0;
}

/**
 * Writes a document into an EMPTY Y.Doc's zdoc fragment and stamps it with
 * the lowest schema its content needs, in one transaction: a client on an
 * older schema keeps editing a document that uses nothing newer. Seeding
 * twice would duplicate the content for everyone, so a doc that already has
 * content is refused.
 */
export function seedYDoc(ydoc: Y.Doc, doc: JSONContent, origin: unknown = 'zdoc-seed'): void {
  const fragment = ydoc.getXmlFragment(ZDOC_FRAGMENT);
  if (fragment.length > 0) throw new Error('seedYDoc: the Y.Doc already has zdoc content');

  const schema = getEditorSchema();
  // Only a schema-valid document: y-tiptap deletes what the schema cannot build.
  const valid = toValidDoc(doc, schema).doc.toJSON();
  ydoc.transact(() => {
    prosemirrorJSONToYXmlFragment(schema, valid, fragment);
    ydoc.getMap(ZMETA_MAP).set('schema', requiredSchema(valid));
  }, origin);
}

export interface ReadYDoc {
  doc: JSONContent;
  /** The schema version the content was written for; null when unstamped. */
  schema: number | null;
  /** True when the content did not fit this schema as-is and was rebuilt. */
  repaired: boolean;
}

/** The document a zdoc Y.Doc holds, schema-valid; an empty document when there is none. */
export function readYDoc(ydoc: Y.Doc): ReadYDoc {
  const fragment = ydoc.getXmlFragment(ZDOC_FRAGMENT);
  const schema = zdocSchemaOf(ydoc);
  if (fragment.length === 0) {
    return { doc: { type: 'doc', content: [{ type: 'paragraph' }] }, schema, repaired: false };
  }
  const { doc, repaired } = toValidDoc(yXmlFragmentToProsemirrorJSON(fragment));
  return { doc: doc.toJSON() as JSONContent, schema, repaired };
}

/** FNV-1a over the UTF-16 code units: a stable 32-bit number for a key. */
function hash32(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * A Y.Doc update that seeds `doc`, written by a client id derived from
 * `seedKey` (say, the note id and a hash of its legacy state). The same input
 * always yields the same bytes, and Yjs applies an update it already has as a
 * no-op — so a migration that retries, or runs twice, never duplicates content.
 */
export function seedUpdate(doc: JSONContent, seedKey: string): Uint8Array {
  const scratch = new Y.Doc({ gc: true });
  scratch.clientID = hash32(seedKey);
  seedYDoc(scratch, doc);
  const update = Y.encodeStateAsUpdate(scratch);
  scratch.destroy();
  return update;
}
