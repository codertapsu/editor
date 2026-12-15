import type { MediaAlign } from '@codertapsu/editor-core';

/** The selected embed, as the dock shows it. Plain values only: compared on every transaction. */
export interface EmbedState {
  /** Where its card sits (schema 2): null at the start, the default. */
  align: MediaAlign | null;
}
