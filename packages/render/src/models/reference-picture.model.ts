/**
 * A picture of what a chip points at (ReferenceState.picture): a drawing as it
 * is now, say. It is drawn under a chip that stands alone on its line, as wide
 * as there is room for, 480px at most, on white; in a sentence, a list or a
 * table a chip is only its name. It is drawn, never stored.
 */
export interface ReferencePicture {
  /**
   * Its address, for a plain `<img>`: http or https, or a path on the page's
   * own origin. Give a changed picture a new address. Where one does not load,
   * the chip is only its name again, and what it points at is asked for once
   * more, as the picture may have changed since the answer.
   */
  src: string;
  /** Its size in pixels, both above 0, or it is not drawn: its room is kept while it loads, so that no line jumps. */
  width: number;
  height: number;
}
