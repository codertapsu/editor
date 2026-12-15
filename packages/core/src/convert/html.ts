import type { JSONContent } from '@tiptap/core';
import { DOMParser as SchemaParser } from '@tiptap/pm/model';

import { getEditorSchema } from '../schema/extensions.js';
import { withLinkHrefs } from '../schema/link-hrefs.js';
import { toValidDoc } from './sanitize.js';

type Json = Record<string, unknown>;

/** Parses HTML into a document. The platform's DOMParser in a browser; jsdom or similar in Node. */
export type HtmlParser = (html: string) => Document;

export interface HtmlImportOptions {
  /**
   * How to parse HTML. Defaults to the platform DOMParser. Without one (Node,
   * unless a parser is passed) HTML is read as text, one paragraph per block.
   */
  parseHtml?: HtmlParser;
}

// Bounds on a stored blob: far above anything typed by hand, there so a corrupt
// or hostile attribute cannot make a reader do unbounded work.
const MAX_BLOB_LENGTH = 5_000_000;
const MAX_BLOCKS = 5_000;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Decodes the entities HTML serializers write, each exactly once. */
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (name.startsWith('#')) {
      const hex = name[1] === 'x' || name[1] === 'X';
      const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? entity;
  });
}

/** What makes a block worth restoring: id, type, value and a sane order. */
function isRestorableBlock(block: unknown): block is Json & { id: string } {
  if (!isRecord(block)) {
    return false;
  }
  if (typeof block['id'] !== 'string' || block['id'].length === 0) {
    return false;
  }
  if (typeof block['type'] !== 'string' || block['type'].length === 0) {
    return false;
  }
  if (!Array.isArray(block['value']) || block['value'].length === 0) {
    return false;
  }

  const meta = block['meta'];
  if (meta === undefined || meta === null) {
    return true;
  }
  if (!isRecord(meta)) {
    return false;
  }
  return meta['order'] === undefined || Number.isFinite(meta['order']);
}

const BLOB_ATTRIBUTE = /\sdata-yoopta-json\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

/**
 * The Yoopta value a Yoopta build embedded in its HTML (the `data-yoopta-json`
 * attribute, blocks as an array), keyed by block id — or null when there is
 * none or it fails validation. The blob, not the visible HTML, is what to
 * read: Yoopta's HTML drops mentions and other inline elements.
 */
export function yooptaFromHtml(html: string): Json | null {
  if (typeof html !== 'string' || html.length > MAX_BLOB_LENGTH) {
    return null;
  }
  if (!html.includes('data-yoopta-json')) {
    return null;
  }

  const match = BLOB_ATTRIBUTE.exec(html);
  const raw = match?.[1] ?? match?.[2];
  if (!raw) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeEntities(raw));
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed['blocks'])) {
    return null;
  }
  if (parsed['blocks'].length === 0 || parsed['blocks'].length > MAX_BLOCKS) {
    return null;
  }

  const value: Json = {};
  for (const block of parsed['blocks']) {
    if (isRestorableBlock(block)) {
      value[block.id] = block;
    }
  }
  return Object.keys(value).length > 0 ? value : null;
}

/**
 * Plain text as a document, one paragraph per line — comment bodies, and
 * descriptions written by bots. Blank lines inside stay as empty paragraphs;
 * blank lines at either end are dropped.
 */
export function textToDoc(text: string): JSONContent {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && lines[0]?.trim() === '') {
    lines.shift();
  }
  while (lines.length > 0 && lines.at(-1)?.trim() === '') {
    lines.pop();
  }

  const content: JSONContent[] = lines.map((line) =>
    line.length > 0 ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' },
  );
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] };
}

/** HTML read as text: block ends and <br> become line breaks, markup goes. */
function htmlAsText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr|section|article|summary)\s*>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  );
}

function platformParser(): HtmlParser | null {
  const Parser = (globalThis as { DOMParser?: typeof DOMParser }).DOMParser;
  return Parser ? (html) => new Parser().parseFromString(html, 'text/html') : null;
}

/**
 * HTML as a document. A Yoopta blob is not considered here (see
 * yooptaFromHtml): this reads the markup itself — what the new editor writes
 * (docToHtml's dialect parses back to the same document), and HTML from bots
 * or older paths — through the schema's own parse rules, so anything the
 * schema does not know is dropped and every URL is validated.
 */
export function htmlToDoc(html: string, options: HtmlImportOptions = {}): JSONContent {
  const parse = options.parseHtml ?? platformParser();
  if (!parse) {
    return textToDoc(htmlAsText(html));
  }

  const schema = getEditorSchema();
  const parsed = SchemaParser.fromSchema(schema).parse(parse(html).body);
  // Links as autolink stores them: the parse rules keep "example.com" as written.
  const linked = parsed.copy(withLinkHrefs(parsed.content));
  return toValidDoc(linked.toJSON(), schema).doc.toJSON() as JSONContent;
}
