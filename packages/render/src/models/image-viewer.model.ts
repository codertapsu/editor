import type { RichContentTexts } from './rich-content-texts.model.js';

/** A picture the viewer shows: its address, as the document draws it, and its description. */
export interface ViewerImage {
  src: string;
  alt?: string | null;
}

/** How the picture viewer opens (openImageViewer). */
export interface ImageViewerOptions {
  /** Its words, in the reader's language. */
  texts: RichContentTexts;
  /**
   * Whether it adds an entry to the browser's history, so that Back closes
   * it: on unless false. Off for a host that manages its history itself.
   */
  history?: boolean;
  /** Called once it has closed, however it closed. */
  onClose?: () => void;
  /** What opened it, a picture pressed: focus goes back to it when the viewer closes. */
  opener?: HTMLElement | null;
}

/** An open picture viewer. */
export interface ImageViewer {
  /** Closes it, as its Close button does. */
  close(): void;
}
