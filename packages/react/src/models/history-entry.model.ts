import type { HistoryReason } from './history-reason.model.js';

/**
 * A version of a note that the host keeps, as its history lists it
 * (HistoryProvider.list). Each is shown as text, never as markup.
 */
export interface HistoryEntry {
  /** What the host loads it by (HistoryProvider.load). */
  id: string;
  /** ISO 8601, or epoch milliseconds. */
  at: string | number;
  /** A display name: the host maps its user ids. */
  author?: string;
  /** Why it was kept; without one, the editor says nothing about it. */
  reason?: HistoryReason;
  /** A name given by hand, at most 80 characters: shown in place of the reason. */
  name?: string;
}
