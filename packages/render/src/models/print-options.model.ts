import type { ReferenceKind } from '@codertapsu/editor-core';

import type { ReferenceStates } from './reference-states.model.js';
import type { RichContentTexts } from './rich-content-texts.model.js';

/** How printRichContent prints a document. */
export interface PrintOptions {
  /** The document's name: a heading over it, and the name a PDF is saved under. */
  title?: string;
  /** The read view's own words, in the reader's language. English when left out. */
  texts?: RichContentTexts;
  /** The class the page's read-view styles are for, where it is not `zdoc-view` (content.scss's `$scope`). */
  viewClass?: string;
  /**
   * What says what each kind of chip points at, as for the read view
   * (EnhanceRichContentOptions): a chip that stands alone on its line has the
   * picture it says under it on paper too (ReferenceState.picture). A chip's
   * words are the stored ones, with it or without. Left out, there are no
   * such pictures.
   */
  references?: Readonly<Partial<Record<ReferenceKind, ReferenceStates>>>;
}
