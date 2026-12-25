import type { ReferenceState } from './reference-state.model.js';

/**
 * What says of one kind of chip what it points at now: the part of a host's
 * provider the read view needs (enhanceRichContent), the whole of which is
 * editor-react's ReferenceProvider. The same object lent to both has its
 * answers shared by them.
 */
export interface ReferenceStates {
  /**
   * The state of each id asked, by id: an id left out keeps its stored
   * label. Asked once for every chip of this kind drawn at the same moment,
   * up to 100 ids a call, only for ids there is no answer for from the last
   * minute. An older answer, an id left out included, is asked for again at
   * its chip's next need (drawn again, focus coming back, the page shown
   * again), and the chip shows it until the new one comes, or on where that
   * call fails. A call that fails is asked again at the next need, never in a
   * loop. `signal` aborts once no chip waits for the answer. Without it,
   * chips show their stored labels.
   */
  resolve?(ids: readonly string[], options: { signal: AbortSignal }): Promise<Record<string, ReferenceState>>;
}
