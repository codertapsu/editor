import type { IconName } from './icon-name.model.js';

/** One choice in the suggestion list: a member to mention, a day, an emoji, a block ("/"), a task or a note. */
export interface SuggestionItem {
  id: string;
  name: string;
  /** A member's picture; a coloured initial shows without one. */
  avatar?: string;
  /** An emoji's character, shown in place of an avatar. */
  glyph?: string;
  /** An icon, shown in place of an avatar ("/" blocks, days, tasks and notes). */
  icon?: IconName;
  /** A second, quieter line under the name: who a person is, a task's project, a day's date with its year. */
  detail?: string;
}
