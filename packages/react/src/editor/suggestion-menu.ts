import type { SuggestionMenu } from '../models/suggestion-menu.model.js';

import { createStore, type Store } from './store.js';

export const SUGGESTION_CLOSED: SuggestionMenu = {
  open: false,
  kind: 'mention',
  loading: false,
  items: [],
  index: 0,
  select: null,
  rect: null,
};

/** The docked list's state, one per editor: "@" and ":" share it, one open at a time. */
export const createSuggestionMenu = (): Store<SuggestionMenu> => createStore(SUGGESTION_CLOSED);

/**
 * Closes the list if it shows `kind`. Both suggestions can be active at once
 * ("@" takes spaces, so "@ 9h :ok" has both): the one with nothing to show
 * must not close the other's list.
 */
export function closeSuggestion(menu: Store<SuggestionMenu>, kind: SuggestionMenu['kind']): void {
  if (menu.get().kind === kind) {
    menu.set({ ...SUGGESTION_CLOSED, kind });
  }
}

/**
 * A physical keyboard in the open list of `kind`: the arrows move the
 * highlight, Enter picks, Escape closes. True when the key was the list's.
 * Never mid-composition, and on a phone the list is tapped.
 */
export function suggestionKeyDown(
  menu: Store<SuggestionMenu>,
  event: KeyboardEvent,
  kind: SuggestionMenu['kind'],
): boolean {
  const current = menu.get();
  if (!current.open || current.kind !== kind || current.loading || event.isComposing) {
    return false;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const step = event.key === 'ArrowDown' ? 1 : -1;
    menu.set({ ...current, index: (current.index + step + current.items.length) % current.items.length });

    return true;
  }
  if (event.key === 'Enter') {
    const item = current.items[current.index];
    if (item) {
      current.select?.(item);
    }

    return Boolean(item);
  }
  if (event.key === 'Escape') {
    closeSuggestion(menu, kind);

    return true;
  }

  return false;
}
