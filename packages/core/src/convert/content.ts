import type { JSONContent } from '@tiptap/core';

import { detectFormat, isZdocEnvelope } from '../envelope.js';
import { htmlToDoc, textToDoc, yooptaFromHtml, type HtmlImportOptions } from './html.js';
import { toValidDoc } from './sanitize.js';
import { yooptaToDoc, type ConversionReport } from './yoopta-json.js';

/** Where a document came from. `yoopta-html` is Yoopta's HTML read through its JSON blob. */
export type ContentSource =
  | 'zdoc'
  | 'pm'
  | 'yoopta'
  | 'yoopta-html'
  | 'html'
  | 'text'
  | 'empty'
  | 'unknown';

export interface ContentConversion {
  doc: JSONContent;
  source: ContentSource;
  /** What a Yoopta conversion simplified or dropped; empty for other sources. */
  report: ConversionReport;
  /** True when a stored document did not fit the schema as-is and was rebuilt. */
  repaired: boolean;
}

const emptyDoc = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] });
const noReport = (): ConversionReport => ({ degraded: {}, dropped: {} });

function validated(json: unknown, source: ContentSource): ContentConversion {
  const { doc, repaired } = toValidDoc(json);
  return { doc: doc.toJSON() as JSONContent, source, report: noReport(), repaired };
}

/**
 * Any stored editor value as a schema-valid document: a zdoc envelope, a bare
 * document, a Yoopta value (notes), Yoopta's HTML with its JSON blob, other
 * HTML (what the new editor writes, bots), or plain text (comment bodies).
 * The one call a reader or an editor needs for whatever a column holds. Never
 * throws; anything unreadable becomes an empty document marked `unknown`.
 */
export function contentToDoc(value: unknown, options: HtmlImportOptions = {}): ContentConversion {
  try {
    switch (detectFormat(value)) {
      case 'empty':
        return { doc: emptyDoc(), source: 'empty', report: noReport(), repaired: false };
      case 'zdoc':
        return validated(isZdocEnvelope(value) ? value.doc : null, 'zdoc');
      case 'pm':
        return validated(value, 'pm');
      case 'yoopta': {
        const { doc, report } = yooptaToDoc(value);
        return { doc, source: 'yoopta', report, repaired: false };
      }
      case 'html': {
        const html = value as string;
        const blob = yooptaFromHtml(html);
        if (blob) {
          const { doc, report } = yooptaToDoc(blob);
          return { doc, source: 'yoopta-html', report, repaired: false };
        }
        return {
          doc: htmlToDoc(html, options),
          source: 'html',
          report: noReport(),
          repaired: false,
        };
      }
      case 'text':
        return {
          doc: textToDoc(value as string),
          source: 'text',
          report: noReport(),
          repaired: false,
        };
      default:
        return { doc: emptyDoc(), source: 'unknown', report: noReport(), repaired: false };
    }
  } catch {
    return { doc: emptyDoc(), source: 'unknown', report: noReport(), repaired: false };
  }
}
