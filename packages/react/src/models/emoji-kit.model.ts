import type { EmojiIndex } from '../editor/emoji-index.js';

/** What the ":" suggestion needs from emoji-mart, once downloaded. */
export interface EmojiKit {
  index: EmojiIndex;
  /** Records a pick in emoji-mart's own record, for its picker's "Frequently used". */
  remember: (id: string) => void;
}
