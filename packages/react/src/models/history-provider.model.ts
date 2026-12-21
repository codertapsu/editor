import type { HistoryEntry } from './history-entry.model.js';

/**
 * The versions of a note that the host keeps (EditorHost.history), behind
 * the note's More options: the editor lists them, shows one read-only,
 * restores one, and asks for one to be kept by hand. The host keeps them,
 * on its server say, saving one on its own as it sees fit (on a timer, or
 * as an editing session ends); the editor stores none itself.
 *
 * Each call may fail: the editor says so, and offers to try again. A request
 * the editor no longer needs, because its sheet closed or another version
 * was picked, is aborted through `signal`.
 */
export interface HistoryProvider {
  /** Newest first. */
  list(options: { signal: AbortSignal }): Promise<readonly HistoryEntry[]>;
  /** A stored value: an envelope, a document's JSON, HTML or text (readEditorValue reads any). */
  load(id: string, options: { signal: AbortSignal }): Promise<unknown>;
  /**
   * Keeps the document as it is now as a version: by hand ('manual'), with
   * the name it was given if any, or just before a restore replaces it
   * ('pre-restore'), so that what the restore replaced stays in the history.
   * A restore waits for it, and restores nothing if it fails. Without it, the
   * editor offers no "Save this version", and restores without keeping the
   * document first.
   *
   * On a shared document the server keeps the document as it has it, which
   * may not yet have this person's latest changes: make sure first that they
   * have reached it (the handle's changesReached, where it has one), so that
   * the version kept has them, and fail when they have not, so that a restore
   * puts nothing back yet.
   */
  checkpoint?(options: { name?: string; reason: 'manual' | 'pre-restore' }): Promise<void>;
}
