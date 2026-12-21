import type { ReferenceItem } from './reference-item.model.js';
import type { ReferenceState } from './reference-state.model.js';

/**
 * Where one kind of chip comes from (EditorHost.references): the host's
 * search for the list, and its resolve for what each chip shows now.
 */
export interface ReferenceProvider {
  /**
   * The items for what was typed after the trigger, or in the search sheet:
   * asked about 200 ms after typing pauses, and possibly for an empty query
   * ("[[" alone, the sheet as it opens), where recent items suit. `signal`
   * aborts once a newer query replaces this one. After a query that finds
   * nothing, more words typed on after it ("#12 is fixed" after "#12") are
   * not asked about, while a longer word is, for a search that needs more
   * of one.
   */
  search(query: string, options: { signal: AbortSignal }): Promise<ReferenceItem[]>;
  /**
   * The state of each id asked, by id: an id left out keeps its stored
   * label, and is not asked about again while the page is open. The editor
   * asks once for every chip of this kind it draws at the same moment, up to
   * 100 ids a call, only for ids it does not know yet, and keeps each answer
   * for the page's life; a call that fails is asked again on the next need
   * (focus coming back, the page shown again), never in a loop. `signal`
   * aborts once no chip waits for the answer. Without it, chips show their
   * stored labels.
   */
  resolve?(ids: readonly string[], options: { signal: AbortSignal }): Promise<Record<string, ReferenceState>>;
}
