import type { JSONContent } from '@tiptap/core';

import { chipIcon } from './chip-icon.js';

/**
 * Inline content as plain text, as a table of contents lists a heading: a
 * mention as its name, as the read view draws it: "@" before a person's, and
 * a task's, a note's or a day's chip as its label alone.
 */
export function plainText(content: JSONContent[] | undefined): string {
  return (content ?? [])
    .map((node) => {
      switch (node.type) {
        case 'text':
          return node.text ?? '';
        case 'hardBreak':
          return ' ';
        case 'mention': {
          const label: unknown = node.attrs?.['label'];
          const id: unknown = node.attrs?.['id'];
          // A chip without a label reads as its id, as it is drawn.
          return chipIcon(node.attrs?.['kind']) ? String(label || id || '') : `@${String(label ?? id ?? '')}`;
        }
        default:
          return plainText(node.content);
      }
    })
    .join('');
}

/**
 * A to-do's name, its checkbox's in the editor and in the read view alike:
 * the item's own line (its first paragraph) as plain text, its spaces run
 * together. Never what is indented under it: a sub-to-do names its own box.
 * Empty when the line is, for the caller to say so in the reader's language.
 */
export function todoName(firstChild: JSONContent | undefined): string {
  if (firstChild?.type !== 'paragraph') {
    return '';
  }

  return plainText(firstChild.content).replace(/\s+/g, ' ').trim();
}
