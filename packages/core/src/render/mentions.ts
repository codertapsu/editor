import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { toValidDoc } from '../convert/sanitize.js';
import { isIsoDate } from '../dates.js';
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

/**
 * A chip in a document: a `mention` node, which names a person, a page, a day or whatever else an
 * app mentions. A date chip is a mention of kind `date` whose id is the day, `YYYY-MM-DD`.
 */
export interface DocMention {
  /** What the chip names: `user` for a person (also a chip with no kind, as it renders), `date`… */
  kind: string;
  /** What it names: a person's id, a page's, a day as `YYYY-MM-DD`. */
  id: string;
  /** The name it shows, '' when it has none. */
  label: string;
}

/** A mention node as a chip; null for any other node, a chip with no id, or a date chip's id that is no day. */
function chipOf(node: ProseMirrorNode): DocMention | null {
  if (node.type.name !== 'mention') {
    return null;
  }
  const { id, label, kind } = node.attrs;
  if (typeof id !== 'string' || id.length === 0) {
    return null;
  }

  const chip = {
    kind: typeof kind === 'string' && kind.length > 0 ? kind : 'user',
    id,
    label: typeof label === 'string' ? label : '',
  };
  return chip.kind === 'date' && !isIsoDate(id) ? null : chip;
}

/** The chips inside `node`, in document order, each kind and id once: the first keeps its label. */
export function chipsIn(node: ProseMirrorNode): DocMention[] {
  const chips: DocMention[] = [];
  const seen = new Set<string>();

  node.descendants((child) => {
    const chip = chipOf(child);
    if (!chip) {
      return;
    }
    // A kind and an id, joined so that no two pairs read the same.
    const key = JSON.stringify([chip.kind, chip.id]);
    if (!seen.has(key)) {
      seen.add(key);
      chips.push(chip);
    }
  });
  return chips;
}

/**
 * Every chip in the document, each kind and id once, first occurrence first: people, pages, days
 * and whatever else it mentions. Read from the document as it renders, after the schema's repairs,
 * so it lists only the chips a reader sees. A chip needs an id, and a date chip a real day;
 * docMentionIds lists the people alone.
 */
export function docMentions(input: RenderableDoc): DocMention[] {
  return chipsIn(toValidDoc(docJson(input)).doc);
}
