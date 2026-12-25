import type { SuggestionItem } from './suggestion-item.model.js';

/**
 * What the suggestion list shows: for "@" members and days, for ":" emoji,
 * for "/" blocks, for "#" tasks and for "[[" notes, with the other things a
 * host lends (kind 'note' for them all).
 */
export interface SuggestionMenu {
  open: boolean;
  kind: 'mention' | 'emoji' | 'slash' | 'task' | 'note';
  /**
   * Its choices are on their way, and it takes no key: the emoji set's first
   * use, a quiet line rather than an empty list; or the next answer of "#"
   * or "[[", once a word has been typed past what the list shows.
   */
  loading: boolean;
  /**
   * "#" or "[[" could not search: a quiet line says so in place of choices,
   * and takes no key but Escape. Not the same as finding nothing, which
   * closes the list.
   */
  failed?: boolean;
  items: SuggestionItem[];
  /** "[[" searches more than notes: the list is named for them all. */
  mixed?: boolean;
  index: number;
  select: ((item: SuggestionItem) => void) | null;
  /** Where the query is on screen, read on each use: on desktop the list sits at it. */
  rect: (() => DOMRect | null) | null;
}
