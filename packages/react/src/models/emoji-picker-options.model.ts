import type { EditorTranslate } from '../rich-editor-i18n.js';

/** How the emoji sheet's picker is built, on each opening. */
export interface EmojiPickerOptions {
  /** The app's light or dark base at the time (html[data-theme]). */
  theme: 'light' | 'dark';
  /** Touch: larger targets, and no focus in the search, so the keyboard stays down. */
  coarse: boolean;
  /** The picker's own words (search, categories), in the app's language. */
  translate: EditorTranslate;
  /** Called inside the tap on an emoji, with the emoji itself and its id. */
  onSelect: (emoji: string, id: string) => void;
}
