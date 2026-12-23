import type { PlaceStorage } from './place-storage.model.js';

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
}
