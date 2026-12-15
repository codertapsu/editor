import { tocDepth } from '@codertapsu/editor-core';

import type { TocEntry } from './models/toc-entry.model.js';

/**
 * A table of contents' entries, from every heading of a document in the
 * order they are drawn (each its level and its text): the headings down to
 * its depth, without those that have no text, each nested under the last
 * one above its level. Each keeps its place among all the headings, which
 * is how an entry names its heading. Both views list them so, and number
 * them alike (1., 1.1., 2.).
 */
export function tocEntries(headings: readonly { level: number; text: string }[], depth: unknown): TocEntry[] {
  const deepest = tocDepth(depth);
  const top: TocEntry[] = [];
  const open: TocEntry[] = [];
  headings.forEach(({ level, text }, index) => {
    if (level > deepest || text === '') {
      return;
    }
    const entry: TocEntry = { index, level, text, children: [] };
    while (open.length > 0 && open[open.length - 1].level >= level) {
      open.pop();
    }
    (open.length > 0 ? open[open.length - 1].children : top).push(entry);
    open.push(entry);
  });
  return top;
}
