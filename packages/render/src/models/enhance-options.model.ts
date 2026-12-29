import type { ReferenceKind } from '@codertapsu/editor-core';

import type { LinkPreviews } from './link-preview.model.js';
import type { PlaceStorage } from './place-storage.model.js';
import type { ReferenceStates } from './reference-states.model.js';

/** How enhanceRichContent wires a read view. */
export interface EnhanceRichContentOptions {
  /**
   * Where the places of videos and sound files are kept, device-local, so
   * that each goes on where it was stopped (keepPlace): the page's
   * localStorage, say. Without it, each starts at the beginning.
   */
  storage?: PlaceStorage;
  /**
   * Whether the picture viewer adds an entry to the browser's history, so
   * that Back closes it: on unless false. Off for a host that manages its
   * history itself.
   */
  viewerHistory?: boolean;
  /**
   * What says what each kind of chip points at now, as an editor's
   * `references` do (EditorHost): the same objects, so that both ask once.
   * A chip then shows its title and its state as they are, "No access" where
   * the reader has none; and a to-do whose task was made of it in this very
   * document (ReferenceState.own) shows whether that is done. One that stands
   * alone on its line has the picture they say its target has under it
   * (ReferenceState.picture). Without it, each shows what was stored with it.
   */
  references?: Readonly<Partial<Record<ReferenceKind, ReferenceStates>>>;
  /**
   * The reader's language ("vi", "en-US"), for a day to read as in the
   * editor ("Tomorrow") rather than as it was stored. A day that has passed,
   * on a to-do still open, is overdue either way.
   */
  locale?: string;
  /**
   * What a page says of itself, for a link that stands alone on its line to
   * be drawn as a card: the editor's own `linkPreview` (EditorHost), so that
   * both ask once. Asked as the reader comes near the link. Without it, a
   * link is a link.
   */
  linkPreview?: LinkPreviews;
}
