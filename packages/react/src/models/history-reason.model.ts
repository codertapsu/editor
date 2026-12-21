/**
 * Why the host kept a version (HistoryEntry.reason): the note was created,
 * the host saved it on its own (on a timer, say, or as an editing session
 * ended), someone saved it by hand, or the editor asked for it just before a
 * restore replaced the document. 'other' is any reason the host has no name
 * for here, and the editor says nothing about it.
 */
export type HistoryReason = 'created' | 'automatic' | 'manual' | 'pre-restore' | 'other';
