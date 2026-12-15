import type { MentionCandidate, MentionSource } from '../rich-editor.models.js';

/** At most this many names in the list: it must fit above the keyboard. */
export const MENTION_LIST_LIMIT = 8;

/**
 * Diacritics off, đ → d, lower case, so "duc" finds "Phạm Minh Đức": on a
 * phone, people type names without tone marks to keep the IME out of it.
 */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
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
