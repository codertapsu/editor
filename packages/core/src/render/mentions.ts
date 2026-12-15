import { toValidDoc } from '../convert/sanitize.js';
import { docJson, type RenderableDoc } from './html.js';

/**
 * Ids of every person mentioned in the document, first occurrence first, each
 * once: the `mentionedUserIds` a comment sends so the server notifies each
 * person exactly once. Read from the document as it renders, after the
 * schema's repairs, so nobody is notified of a mention nobody can see; a
 * mention of anything but a person (`kind` other than `user`) is not one.
 */
export function docMentionIds(input: RenderableDoc): string[] {
  const { doc } = toValidDoc(docJson(input));
  const ids = new Set<string>();

  doc.descendants((node) => {
    if (node.type.name !== 'mention') {
      return true;
    }
    const { id, kind } = node.attrs;
    if (typeof id === 'string' && id.length > 0 && kind === 'user') {
      ids.add(id);
    }
    return false;
  });
  return [...ids];
}
