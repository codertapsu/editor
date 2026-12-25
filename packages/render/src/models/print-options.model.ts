import type { RichContentTexts } from './rich-content-texts.model.js';

/** How printRichContent prints a document. */
export interface PrintOptions {
  /** The document's name: a heading over it, and the name a PDF is saved under. */
  title?: string;
  /** The read view's own words, in the reader's language. English when left out. */
  texts?: RichContentTexts;
  /** The class the page's read-view styles are for, where it is not `zdoc-view` (content.scss's `$scope`). */
  viewClass?: string;
}
