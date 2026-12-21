/**
 * An upload's card in the document (UploadCards): what it draws, the block it
 * stands for, and where that block goes in once the file is in, followed
 * through every change since, as an insert's place is (insertRange).
 */
export interface UploadCardPlace {
  /** The card's own, for as long as it shows: its upload's. */
  id: number;
  /**
   * The files picked, pasted or dropped together share one. Pictures picked
   * for a new image slider go into the one slider the first of them starts.
   */
  group: number;
  /** The card itself, drawn as a widget: never part of the document. */
  dom: HTMLElement;
  /**
   * The block that goes in: 'image', 'video' or 'file', or 'carousel' for a
   * picture that starts an image slider, which the others picked with it
   * then join as slides ('image').
   */
  type: string;
  /** Where the "/query" typed for the insert starts; `to` when there is none. */
  from: number;
  /** The insert's place: where the "+" sheet was opened, a paste's selection, a drop's point. */
  to: number;
  /** The "/query" the block takes the place of, if it is still there as typed; '' for none. */
  text: string;
}
