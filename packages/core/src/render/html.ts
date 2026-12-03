import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { renderToHTMLString } from '@tiptap/static-renderer/pm/html-string';

import { toValidDoc } from '../convert/sanitize.js';
import { isZdocEnvelope, type ZdocEnvelope } from '../envelope.js';
import { getSchemaExtensions } from '../schema/extensions.js';
import { withLinkHrefs } from '../schema/link-hrefs.js';
import { requiredSchema } from '../schema/version.js';

export interface HtmlOptions {
  /**
   * Wrap the output in `<div data-zdoc-schema="N">`, the marker readers use to
   * recognise the dialect; N is the lowest schema the content needs. Default
   * true.
   */
  wrap?: boolean;
}

export type RenderableDoc = JSONContent | ZdocEnvelope | ProseMirrorNode;

export function docJson(input: RenderableDoc): unknown {
  if (isZdocEnvelope(input)) return input.doc;
  return typeof (input as ProseMirrorNode).toJSON === 'function'
    ? (input as ProseMirrorNode).toJSON()
    : input;
}

/**
 * Semantic HTML for a document, with no editor and no DOM — safe on the server.
 *
 * The schema's own renderHTML drives it, so it matches what the editor would
 * output; text and attribute values are escaped by the renderer, and every URL
 * was validated by the node that renders it. Each link points where linkHref
 * says, as paste and imported HTML store it: a bare host or email address
 * stored as written (by 0.3.0) as https or mailto, and one linkHref refuses
 * as its text alone. Mentions keep Yoopta's `data-mention-*` dialect, so
 * builds still on Yoopta read the result.
 */
export function docToHtml(input: RenderableDoc, options: HtmlOptions = {}): string {
  const valid = toValidDoc(docJson(input)).doc;
  const doc = valid.copy(withLinkHrefs(valid.content));
  const html = renderToHTMLString({ extensions: getSchemaExtensions(), content: doc });

  return options.wrap === false
    ? html
    : `<div data-zdoc-schema="${requiredSchema(doc.toJSON())}">${html}</div>`;
}
