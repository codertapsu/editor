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
   * of one. Reject where it could not be made (no connection, a server that
   * is down): the editor says that it could not search, which an empty
   * answer would hide, and typing on asks again.
   */
  search(query: string, options: { signal: AbortSignal }): Promise<ReferenceItem[]>;
  /**
   * The state of each id asked, by id: an id left out keeps its stored
   * label. The editor asks once for every chip of this kind it draws at the
   * same moment, up to 100 ids a call, only for ids it has no answer for
   * from the last minute. An older answer, an id left out included, is
   * asked for again at its chip's next need (drawn again, focus coming back,
   * the page shown again), and the chip shows it until the new one comes,
   * or on where that call fails. A call that fails is asked again at the
   * next need, never in a loop. `signal` aborts once no chip waits for the
   * answer. Without it, chips show their stored labels.
   */
  resolve?(ids: readonly string[], options: { signal: AbortSignal }): Promise<Record<string, ReferenceState>>;
  /**
   * The id of the item a web address points at, or null where it points at
   * none of this kind: a link to the host's own page for a task, pasted
   * alone, goes in as a link as any other, then becomes that task's chip
   * once resolve says the reader may see it, and what it is called. Asked
   * right after the paste goes in, and answered at once, from the address
   * alone, with no request; the address is the one the link stores, always
   * http or https ("example.com/tasks/12" pasted is asked as
   * "https://example.com/tasks/12"). Without it, or without resolve, a
   * pasted link stays a link.
   */
  parseUrl?(url: string): string | null;
  /**
   * Marks a task done, or open again, as the to-do it was made of is ticked
   * or unticked here (ReferenceState.own). Called a few seconds after the
   * press, so that one taken back by then is never told of, nor anybody of
   * it; at once as the page is hidden or the editor goes. May resolve with
   * the task's state from then on; without one, it is taken for done, or
   * open. Reject where it could not be: the box goes back to what it was, and
   * a notice says so, never in the error's own words. An error whose name is
   * `NotAllowedError` says that they may not change this task;
   * `InvalidStateError`, that it can be changed on its own page alone, which
   * the notice offers to open (EditorHost.openReference); any other, that it
   * could not be reached.
   */
  setDone?(id: string, done: boolean): Promise<ReferenceState | void>;
}
