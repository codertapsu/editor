import { docStats, type TextStats } from '@codertapsu/editor-core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/** Each document as it was counted last: in which language, and what it came to. */
const counted = new WeakMap<ProseMirrorNode, { locale: string; stats: TextStats }>();

/**
 * The document's words, characters and reading time, as editor-core's
 * docStats counts a stored one, in `locale`. A document never changes, so
 * each is counted once per language, however often it is asked for: the
 * handle's characterCount, which a host may read on every change, and what
 * shows the counts (createCounts) share each count.
 */
export function docCounts(doc: ProseMirrorNode, locale: string): TextStats {
  const known = counted.get(doc);
  if (known?.locale === locale) {
    return known.stats;
  }
  const stats = docStats(doc, locale);
  counted.set(doc, { locale, stats });

  return stats;
}
