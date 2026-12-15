import type { JSONContent } from '@tiptap/core';

import { toValidDoc } from './convert/sanitize.js';
import { requiredSchema } from './schema/version.js';

export const ZDOC_FORMAT = 'zdoc';
export const ENVELOPE_VERSION = 1;

/**
 * How a rich document is stored (notes.content): the ProseMirror JSON plus the
 * two versions a reader needs — the envelope layout and the schema it was
 * written with.
 */
export interface ZdocEnvelope {
  format: typeof ZDOC_FORMAT;
  v: typeof ENVELOPE_VERSION;
  schema: number;
  doc: JSONContent;
}

/**
 * The envelope for a document, stamped by default with the lowest schema its
 * content needs, so a client on an older schema keeps editing what it can.
 */
export function createEnvelope(
  doc: JSONContent,
  // Judged from the document as the schema reads it: an attribute some
  // extension left on a node, which no reader keeps, must not stamp it newer.
  schema: number = requiredSchema(toValidDoc(doc).doc.toJSON()),
): ZdocEnvelope {
  return { format: ZDOC_FORMAT, v: ENVELOPE_VERSION, schema, doc };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isZdocEnvelope(value: unknown): value is ZdocEnvelope {
  return (
    isRecord(value) &&
    value['format'] === ZDOC_FORMAT &&
    typeof value['v'] === 'number' &&
    typeof value['schema'] === 'number' &&
    isRecord(value['doc']) &&
    value['doc']['type'] === 'doc'
  );
}

function looksLikeYooptaBlock(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value['type'] === 'string' &&
    Array.isArray(value['value']) &&
    (value['meta'] === undefined || isRecord(value['meta']))
  );
}

/**
 * - `zdoc`   a ZdocEnvelope
 * - `pm`     a bare ProseMirror document (`{ type: 'doc' }`)
 * - `yoopta` a Yoopta value: blocks keyed by id
 * - `html`   markup, including Yoopta's `data-yoopta-json` export
 * - `text`   any other string (quick-create, AI and bot drafts)
 * - `empty`  nothing to show: null, '', `{}` (the notes.content default)
 * - `unknown` anything else
 */
export type ContentFormat = 'zdoc' | 'pm' | 'yoopta' | 'html' | 'text' | 'empty' | 'unknown';

export function detectFormat(value: unknown): ContentFormat {
  if (value === null || value === undefined) {
    return 'empty';
  }

  if (typeof value === 'string') {
    const text = value.trim();
    if (text.length === 0) {
      return 'empty';
    }

    return /^<[a-z!]/i.test(text) || text.includes('data-yoopta-json') ? 'html' : 'text';
  }

  if (!isRecord(value)) {
    return 'unknown';
  }
  if (isZdocEnvelope(value)) {
    return 'zdoc';
  }
  if (value['type'] === 'doc') {
    return 'pm';
  }

  const entries = Object.values(value);
  if (entries.length === 0) {
    return 'empty';
  }

  return entries.every(looksLikeYooptaBlock) ? 'yoopta' : 'unknown';
}
