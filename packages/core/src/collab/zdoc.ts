import type { JSONContent } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
// yjs declares its types as ESM only, so the CommonJS build (module node16)
// rejects this import (TS1479) though yjs ships a CJS build that require()
// loads fine. A no-op for the ESM build.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- @ts-expect-error would fail the ESM build
// @ts-ignore TS1479
import * as Y from 'yjs';

import { toValidDoc } from '../convert/sanitize.js';
import { getEditorSchema } from '../schema/extensions.js';
import { attributeSchema, introducedIn, newestSchema, requiredSchema } from '../schema/version.js';

/** The Y.XmlFragment the editor binds to (Tiptap's Collaboration `field`). */
export const ZDOC_FRAGMENT = 'zdoc';
/** A Y.Map the server owns: which schema the content needs, and which seeding it descends from. */
export const ZMETA_MAP = 'zmeta';
const SCHEMA_KEY = 'schema';
const EPOCH_KEY = 'epoch';

/** The schema version a Y.Doc's content was written for, or null if not a zdoc Y.Doc. */
export function zdocSchemaOf(ydoc: Y.Doc): number | null {
  const schema = ydoc.getMap(ZMETA_MAP).get(SCHEMA_KEY);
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
  if (fragment.length > 0) {
    throw new Error('seedYDoc: the Y.Doc already has zdoc content');
  }

  const schema = getEditorSchema();
  // Only a schema-valid document: y-tiptap deletes what the schema cannot build.
  const valid = toValidDoc(doc, schema).doc.toJSON();
  ydoc.transact(() => {
    prosemirrorJSONToYXmlFragment(schema, valid, fragment);
    const zmeta = ydoc.getMap(ZMETA_MAP);
    zmeta.set(EPOCH_KEY, String(ydoc.clientID));
    zmeta.set(SCHEMA_KEY, requiredSchema(valid));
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
 * yields the same bytes from the same editor-core version, and Yjs applies an
 * update it already has as a no-op — so a migration that retries, or runs
 * twice, never duplicates content. Not across versions: 0.3.0 also writes
 * the epoch, at the clock where 0.2.0 wrote the stamp, so seeds of one key
 * by two versions collide. Put the version in the key, or never retry a
 * seed across an upgrade.
 */
export function seedUpdate(doc: JSONContent, seedKey: string): Uint8Array {
  const scratch = new Y.Doc({ gc: true });
  scratch.clientID = hash32(seedKey);
  seedYDoc(scratch, doc);
  const update = Y.encodeStateAsUpdate(scratch);
  scratch.destroy();
  return update;
}

/** The epoch zmeta holds, if it holds one: a non-empty string, else nothing. */
function storedEpoch(zmeta: Y.Map<unknown>): string | null {
  const stored = zmeta.get(EPOCH_KEY);
  return typeof stored === 'string' && stored.length > 0 ? stored : null;
}

/**
 * Which seeding a zdoc Y.Doc's content descends from. It changes when the
 * server seeds the doc again (a REST write reset it), so a client holding Y
 * state from another epoch drops it instead of syncing it back in; it does
 * not change when the schema stamp is raised. Seeds write it to zmeta; for a
 * doc seeded before that, it is the client id that wrote the schema stamp,
 * as servers derived it until then.
 */
export function zdocEpochOf(ydoc: Y.Doc): string | null {
  const zmeta = ydoc.getMap(ZMETA_MAP);
  const stored = storedEpoch(zmeta);
  if (stored !== null) {
    return stored;
  }

  const stamp = zmeta._map.get(SCHEMA_KEY);
  return stamp ? String(stamp.id.client) : null;
}

/**
 * Raises a zdoc Y.Doc's schema stamp to `schema`, keeping its epoch: the
 * epoch is written down first (a doc seeded before it was stored derives it
 * from the stamp's writer, which raising would change). False, and nothing
 * written, unless the doc is stamped already (it holds zdoc content: an
 * unstamped one may be a Yoopta room, which a stamp would turn into an empty
 * zdoc one) and `schema` is a whole number higher than its stamp. Only the
 * server writes zmeta; clients are refused updates that touch it.
 */
export function raiseZdocSchema(ydoc: Y.Doc, schema: number, origin: unknown = 'zdoc-raise'): boolean {
  const current = zdocSchemaOf(ydoc);
  if (current === null || !Number.isInteger(schema) || schema < 1 || schema <= current) {
    return false;
  }

  const epoch = zdocEpochOf(ydoc);
  ydoc.transact(() => {
    const zmeta = ydoc.getMap(ZMETA_MAP);
    // Written down unless zmeta holds one zdocEpochOf reads: one test, both places.
    if (epoch !== null && storedEpoch(zmeta) === null) {
      zmeta.set(EPOCH_KEY, epoch);
    }
    zmeta.set(SCHEMA_KEY, schema);
  }, origin);
  return true;
}

/** The highest schema anything in a Y.Xml subtree needs: its node types and the attributes they carry. */
function subtreeSchema(type: unknown): number {
  if (!(type instanceof Y.XmlElement)) {
    return 1;
  }

  let version = introducedIn(type.nodeName);
  for (const [key, value] of Object.entries(type.getAttributes())) {
    version = Math.max(version, attributeSchema(type.nodeName, key, value));
  }
  for (const child of type.toArray()) {
    version = Math.max(version, subtreeSchema(child));
  }
  return version;
}

/**
 * Calls `onNeed(n)` when a change to a zdoc Y.Doc's content needs schema n,
 * higher than its stamp: an inserted node of a newer type, or a newer
 * attribute set on a node. It runs inside the writer's transaction, before
 * Yjs emits that transaction's update, so a server can switch older clients
 * to read-only (and raise the stamp, raiseZdocSchema) before the change
 * reaches them. A node type or an attribute this build does not know counts
 * as newer than the newest it does (a newer client's), so a room stamped
 * with that newest one is still raised for it. Typing costs next to
 * nothing: an event on text adds only text, which needs nothing (a node
 * embedded in it is checked like any other). Returns the
 * function that stops watching.
 */
export function watchZdocSchema(ydoc: Y.Doc, onNeed: (schema: number, transaction: Y.Transaction) => void): () => void {
  const fragment = ydoc.getXmlFragment(ZDOC_FRAGMENT);
  const newest = newestSchema();
  const observer = (events: Y.YEvent<Y.AbstractType<unknown>>[], transaction: Y.Transaction) => {
    const stamp = zdocSchemaOf(ydoc) ?? 1;
    // Stamped past what this build knows: nothing here can tell it more.
    if (stamp > newest) {
      return;
    }

    let needed = stamp;
    for (const event of events) {
      const { target } = event;
      if (target instanceof Y.XmlElement) {
        event.changes.keys.forEach((change, key) => {
          if (change.action !== 'delete') {
            needed = Math.max(needed, attributeSchema(target.nodeName, key, target.getAttribute(key)));
          }
        });
      }
      event.changes.added.forEach((item) => {
        needed = Math.max(needed, subtreeSchema((item.content as { type?: unknown }).type));
      });
    }
    if (needed > stamp) {
      onNeed(needed, transaction);
    }
  };
  fragment.observeDeep(observer);
  return () => fragment.unobserveDeep(observer);
}
