import { foldText } from '@codertapsu/editor-core';

import type { MentionCandidate, MentionSource } from '../rich-editor.models.js';

/** At most this many names in the list: it must fit above the keyboard. */
export const MENTION_LIST_LIMIT = 8;

/**
 * Text as a search compares it, with editor-core's foldText: lower case,
 * diacritics off and đ written d, so "da nang" finds "Đà Nẵng". On a phone,
 * people type without tone marks to keep the IME out of it. The "/" menu
 * matches its items the same way.
 */
export function fold(text: string): string {
  return foldText(text).folded;
}

/**
 * The candidates for an @ query. A list already in memory is matched here,
 * ignoring diacritics; otherwise the resource's fetcher searches.
 */
export async function findMentionOptions(
  query: string,
  resource: MentionSource | undefined,
): Promise<MentionCandidate[]> {
  if (resource?.initialData) {
    const wanted = fold(query.trim());
    const matches = wanted
      ? resource.initialData.filter((option) => fold(option.name).includes(wanted))
      : resource.initialData;

    return matches.slice(0, MENTION_LIST_LIMIT);
  }
  if (typeof resource?.fetcher === 'function') {
    return (await resource.fetcher(query)).slice(0, MENTION_LIST_LIMIT);
  }

  return [];
}
