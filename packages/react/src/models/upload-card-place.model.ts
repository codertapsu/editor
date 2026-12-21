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
  /**
   * The card itself, drawn as a widget: never part of the document. Null
   * for a place held for files whose cards are not drawn yet, while what
   * draws them loads: followed all the same, it shows nothing.
   */
  dom: HTMLElement | null;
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
  /**
   * Where the place goes when something is put in right at it: after it
   * (1), as an insert's place does, and for a card just before a block that
   * went in for a file picked with it; before it (-1) for a card just after
   * such a block, which stays with that block.
   */
  assoc: -1 | 1;
  /** The "/query" the block takes the place of, if it is still there as typed; '' for none. */
  text: string;
}
