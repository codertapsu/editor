import type { TextStats } from '@codertapsu/editor-core';

/**
 * An editor's words, characters and reading time (createCounts), for what
 * shows them: a store for useSyncExternalStore. Counted only while something
 * listens, or when asked.
 */
export interface EditorCounts {
  /**
   * The counts the listeners are shown: those of the document as it was at
   * most COUNTS_DELAY_MS ago. The same object until they change. Counted
   * when first asked for, so what opens shows the document as it is then.
   */
  get(): TextStats;
  /** The counts of the document as it is now, counted at once if it changed since it was last counted. */
  now(): TextStats;
  /** Called when the counts shown change; returns what stops it. */
  subscribe(listener: () => void): () => void;
}
