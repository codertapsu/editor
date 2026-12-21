import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { toValidDoc } from '../convert/sanitize.js';
import { docJson, type RenderableDoc } from './html.js';

function leafText(leaf: ProseMirrorNode): string {
  if (leaf.type.name === 'mention') {
    const label = leaf.attrs['label'];
    return typeof label === 'string' && label ? `@${label}` : '';
  }
  return leaf.type.name === 'hardBreak' ? '\n' : '';
}

/**
 * A text block as one line of docToText: mentions read `@Name`, like the chip, hard breaks are
 * line breaks, and the ends are trimmed.
 */
export function lineText(block: ProseMirrorNode): string {
  return block.textBetween(0, block.content.size, undefined, leafText).trim();
}

/**
 * The document as plain text, one line per text block — the comment `body`
 * the server turns into notification snippets. Mentions read `@Name`, like the
 * chip; media contributes nothing.
 */
export function docToText(input: RenderableDoc): string {
  const { doc } = toValidDoc(docJson(input));
  const lines: string[] = [];

  doc.descendants((node) => {
    if (!node.isTextblock) {
      return true;
    }

    const line = lineText(node);
    if (line.length > 0) {
      lines.push(line);
    }
    return false;
  });

  return lines.join('\n');
}
