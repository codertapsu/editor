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
 * How well a person answers what was typed (folded): 0 where their name, or a
 * word of it, starts with it, as people type a given name wherever it stands,
 * or where it is another word for them (`aliases`); 1 where it is inside a
 * word; null where it is not in their name.
 */
function rank({ name, aliases }: MentionCandidate, wanted: string): 0 | 1 | null {
  const folded = fold(name);
  if (` ${folded}`.includes(` ${wanted}`) || aliases?.some((alias) => fold(alias) === wanted)) {
    return 0;
  }

  return folded.includes(wanted) ? 1 : null;
}

/**
 * The candidates for an @ query. A list already in memory is matched here,
 * ignoring diacritics, the names it starts first ("m" is Mai before Tâm), and
 * else in the list's own order; otherwise the resource's fetcher searches.
 */
export async function findMentionOptions(
  query: string,
  resource: MentionSource | undefined,
): Promise<MentionCandidate[]> {
  if (resource?.initialData) {
    const wanted = fold(query.trim());
    if (!wanted) {
      return resource.initialData.slice(0, MENTION_LIST_LIMIT);
    }
    const ranked = resource.initialData.map((person) => ({ person, at: rank(person, wanted) }));

    return [0, 1]
      .flatMap((wantedRank) => ranked.filter(({ at }) => at === wantedRank).map(({ person }) => person))
      .slice(0, MENTION_LIST_LIMIT);
  }
  if (typeof resource?.fetcher === 'function') {
    return (await resource.fetcher(query)).slice(0, MENTION_LIST_LIMIT);
  }

  return [];
}
