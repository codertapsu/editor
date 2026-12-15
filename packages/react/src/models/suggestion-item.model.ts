import type { IconName } from './icon-name.model.js';

/** One choice in the suggestion list: a member to mention, an emoji, or a block ("/"). */
export interface SuggestionItem {
  id: string;
  name: string;
  /** A member's picture; a coloured initial shows without one. */
  avatar?: string;
  /** An emoji's character, shown in place of an avatar. */
  glyph?: string;
  /** An icon, shown in place of an avatar ("/" blocks). */
  icon?: IconName;
}
