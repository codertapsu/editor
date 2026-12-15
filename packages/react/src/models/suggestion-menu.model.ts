import type { SuggestionItem } from './suggestion-item.model.js';

/** What the suggestion list shows: for "@" a member list, for ":" emoji, for "/" blocks. */
export interface SuggestionMenu {
  open: boolean;
  kind: 'mention' | 'emoji' | 'slash';
  /** Its choices are on their way (the emoji set's first use): a quiet line, not an empty list. */
  loading: boolean;
  items: SuggestionItem[];
  index: number;
  select: ((item: SuggestionItem) => void) | null;
  /** Where the query is on screen, read on each use: on desktop the list sits at it. */
  rect: (() => DOMRect | null) | null;
}
