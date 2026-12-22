import type { TextStats } from '@codertapsu/editor-core';

/**
 * An editor's words, characters and reading time (createCounts), for what
 * shows them: a store for useSyncExternalStore. Counted when first asked
 * for, then only while something listens.
 */
export interface EditorCounts {
  /**
   * The counts the listeners are shown: those of the document as it was at
   * most COUNTS_DELAY_MS ago. The same object until they change. Counted
   * when first asked for, so what opens shows the document as it is then.
   */
  get(): TextStats;
  /** Called when the counts shown change; returns what stops it. */
  subscribe(listener: () => void): () => void;
  /**
   * Whether the counts shown came with an edit this person made here:
   * typing, a paste, their undo. Not with a document loaded (the host's
   * value, a draft coming back, a version restored), nor another person's
   * change, nor what the editor opened with. A limit's counter speaks only
   * for those it is shown with.
   */
  byEdit(): boolean;
}
