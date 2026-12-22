import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { toValidDoc } from '../convert/sanitize.js';
import { chipAsText } from './chip-text.js';
import { docJson, type RenderableDoc } from './html.js';

function leafText(leaf: ProseMirrorNode): string {
  if (leaf.type.name === 'mention') {
    return chipAsText(leaf.attrs);
  }
  return leaf.type.name === 'hardBreak' ? '\n' : '';
}

/**
 * A text block as one line of docToText: chips read as chipAsText says them (a person `@Name`, a
 * task's or a note's title, a day's label), hard breaks are line breaks, and the ends are trimmed.
 */
export function lineText(block: ProseMirrorNode): string {
  return block.textBetween(0, block.content.size, undefined, leafText).trim();
}

/**
 * The document as plain text, one line per text block — the comment `body`
 * the server turns into notification snippets. Chips read as chipAsText says
 * them (a person `@Name`, a task's or a note's title, a day's label); media
 * contributes nothing.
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
