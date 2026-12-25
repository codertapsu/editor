import type { KeptPassage } from '@codertapsu/editor-render/comments';

import type { Store } from '../editor/store.js';

/** The commented passages of one text, as the list of comments sees them: an editor's text, or a read view's. */
export interface PassageMarks {
  /** Marks these, in place of those marked before. */
  show: (passages: readonly (KeptPassage & { id: string })[]) => void;
  /** Which of them are in the text now, in its order. */
  readonly found: Store<readonly string[]>;
  /** Marks one of them more strongly; null for none. */
  point: (id: string | null) => void;
  /** Brings one on the screen, out of what hides it. */
  reveal: (id: string) => void;
  /** What is selected of the text; null for nothing that has words. */
  selected: () => KeptPassage | null;
  /** Marks a passage as one being commented on, which no thread is about yet; null once that is over. */
  hold: (passage: KeptPassage | null) => void;
  destroy: () => void;
}
