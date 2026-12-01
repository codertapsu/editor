import type { JSONContent } from '@tiptap/core';

import { introducedIn } from '../schema/version.js';
import { toValidDoc } from './sanitize.js';

/**
 * How a node of a newer schema reads in an older one: what it becomes there,
 * built from its children, already lowered. A node newer than the target
 * with no rule here is unwrapped (its children stay).
 */
export type Lowering = (node: JSONContent, children: JSONContent[]) => JSONContent[];

export const NODE_LOWERINGS: Record<string, Lowering> = {
  // Its slides, images and lines of text, one after another.
  carousel: (_node, children) => children,
  // Each tab's title in bold, then its panel.
  tabs: (_node, children) => children,
  tab: (_node, children) => children,
  tabTitle: (node) =>
    node.content?.length
      ? [
          {
            type: 'paragraph',
            content: node.content.map((text) => ({ ...text, marks: [{ type: 'bold' }] })),
          },
        ]
      : [],
};

function lowerNode(node: JSONContent, schema: number): JSONContent[] {
  const children = (node.content ?? []).flatMap((child) => lowerNode(child, schema));
  const type = node.type ?? '';

  if (introducedIn(type) > schema) {
    const lowering = NODE_LOWERINGS[type];
    return lowering ? lowering(node, children) : children;
  }

  const attrs = node.attrs
    ? Object.fromEntries(
        Object.entries(node.attrs).filter(([key]) => introducedIn(type, key) <= schema),
      )
    : undefined;
  return [
    {
      ...node,
      ...(attrs ? { attrs } : {}),
      ...(node.content ? { content: children } : {}),
    },
  ];
}

/**
 * A document as an older schema can hold it: what a client on that schema
 * is served instead of content it would drop or flatten. Newer nodes become
 * their nearest older form (NODE_LOWERINGS), newer attributes are left out.
 * The result is schema-valid; at or above the current version, the document
 * comes back as it is.
 */
export function lowerDoc(doc: JSONContent, schema: number): JSONContent {
  const lowered = (doc.content ?? []).flatMap((node) => lowerNode(node, schema));
  return toValidDoc({ ...doc, type: 'doc', content: lowered }).doc.toJSON() as JSONContent;
}
