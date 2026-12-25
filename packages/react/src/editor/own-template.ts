import { chipAsText } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/** At most this many characters in a template's name. */
export const TEMPLATE_NAME_LIMIT = 80;

/** A person's chip as the words of their name, without the "@": a chip would tell them each time the template is used. */
const nameOf = (chip: JSONContent): JSONContent[] => {
  const name = chipAsText(chip.attrs).replace(/^@/, '');

  return name ? [{ type: 'text', text: name, ...(chip.marks ? { marks: chip.marks } : {}) }] : [];
};

const isPerson = ({ type, attrs }: JSONContent) => type === 'mention' && (attrs?.['kind'] ?? 'user') === 'user';

/**
 * A document as a template of it is kept: to start from, not as it was left.
 * Its to-dos are not done yet, and the people named in it are words.
 */
export function asTemplate({ content, ...node }: JSONContent): JSONContent {
  const own = node.type === 'taskItem' ? { ...node, attrs: { ...node.attrs, checked: false } } : node;

  return content
    ? { ...own, content: content.flatMap((child) => (isPerson(child) ? nameOf(child) : [asTemplate(child)])) }
    : own;
}

/** A textblock's words, chips as they read, on one line. */
const wordsOf = (node: ProseMirrorNode): string =>
  node
    .textBetween(0, node.content.size, ' ', (leaf) => (leaf.type.name === 'mention' ? chipAsText(leaf.attrs) : ' '))
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What a template of this document may be called, for the person to change:
 * the document's own name, where the page keeps one (EditorHost.title), else
 * its first heading, else its first line with words. '' where there is none.
 */
export function templateName(doc: ProseMirrorNode, title: string | null | undefined): string {
  let heading = '';
  let line = '';
  doc.descendants((node) => {
    if (heading || !node.isTextblock) {
      return !heading;
    }
    const words = wordsOf(node);
    if (node.type.name === 'heading') {
      heading = words;
    }
    line ||= words;

    return false;
  });

  // By characters, not UTF-16 units, so that none is cut in two.
  return Array.from(title?.trim() || heading || line)
    .slice(0, TEMPLATE_NAME_LIMIT)
    .join('')
    .trim();
}
