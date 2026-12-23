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

/** The DOM id of the list's `index`-th option, for the textbox's aria-activedescendant. */
export const suggestionOptionId = (listId: string, index: number) => `${listId}-${index}`;

type ListCode = typeof import('../mobile/suggestion-list.js');

/**
 * The list itself (mobile/suggestion-list.tsx, with what places it at the
 * caret and what reads typed days): a chunk of its own, off the editor's
 * first load, loaded as an editor first takes focus, before a list can open,
 * and shared by every editor on the page. One that fails to load is asked for
 * again at the next focus, as a list opens, or as "@" reads a day. Until an
 * editor draws its list, the code on its way still, failed, or in but not yet
 * drawn by that editor's next render, no list shows there, and the keys a
 * list would take stay the editor's (suggestionKeyDown): a trigger typed
 * meanwhile stays text as typed, and its list shows as the code comes if it
 * is still open then.
 */
let listLoading: Promise<ListCode> | null = null;

export function loadSuggestionList(): Promise<ListCode> {
  listLoading ??= import(/* webpackChunkName: "editor-suggestions" */ '../mobile/suggestion-list.js').catch(
    (error: unknown) => {
      listLoading = null;
      throw error;
    },
  );

  return listLoading;
}

/**
 * The menus whose editor names a drawn list: from the commit that draws it,
 * as its textbox's aria-controls is set (rich-editor-root.tsx), to the one
 * that takes it away. Per editor, not per page: another editor having the
 * list's code draws nothing here.
 */
const drawnLists = new WeakSet<Store<SuggestionMenu>>();

/** Marks whether `menu`'s editor names a drawn list now, which gives that list the keys. */
export function markSuggestionListDrawn(menu: Store<SuggestionMenu>, drawn: boolean): void {
  if (drawn) {
    drawnLists.add(menu);
  } else {
    drawnLists.delete(menu);
  }
}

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
 * A line in its place, that the search failed, has nothing to choose, and
 * takes none (Escape still puts it away: Tiptap's own doing).
 * Never mid-composition, and on a phone the list is tapped; nor while this
 * editor names no drawn list (markSuggestionListDrawn): its code on its way
 * still, failed to load, or in but not drawn here yet, or the list hidden,
 * the editor's focus or keyboard gone with the menu still open. Enter is a
 * new line then.
 */
export function suggestionKeyDown(
  menu: Store<SuggestionMenu>,
  event: KeyboardEvent,
  kind: SuggestionMenu['kind'],
): boolean {
  const current = menu.get();
  if (
    !current.open ||
    current.kind !== kind ||
    current.loading ||
    current.failed ||
    event.isComposing ||
    !drawnLists.has(menu)
  ) {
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
