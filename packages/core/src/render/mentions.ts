import { docJson, type RenderableDoc } from './html.js';

/**
 * Ids of every mention in the document, first occurrence first, each once —
 * the `mentionedUserIds` a comment sends so the server notifies each person
 * exactly once.
 */
export function docMentionIds(input: RenderableDoc): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();

  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const { type, attrs, content } = node as {
      type?: unknown;
      attrs?: { id?: unknown };
      content?: unknown;
    };

    if (
      type === 'mention' &&
      typeof attrs?.id === 'string' &&
      attrs.id.length > 0 &&
      !seen.has(attrs.id)
    ) {
      seen.add(attrs.id);
      ids.push(attrs.id);
    }
    if (Array.isArray(content)) content.forEach(visit);
  };

  visit(docJson(input));
  return ids;
}
