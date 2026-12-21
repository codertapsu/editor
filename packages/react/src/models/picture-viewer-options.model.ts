import type { RichContentTexts } from '@codertapsu/editor-render';

/** What the editor's pictures say when they open in the picture viewer (PictureViewer). */
export interface PictureViewerOptions {
  /**
   * The read view's words, which the viewer speaks, in the editor's
   * language: read each time it opens, and as the pictures are named while
   * the editor takes no edits ("Picture 2 of 5").
   */
  texts: () => RichContentTexts;
}
