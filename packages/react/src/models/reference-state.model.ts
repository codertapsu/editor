/**
 * What a chip points at, as the reader may see it now (ReferenceProvider's
 * resolve): its current label and status where they have access, and only
 * `access: false` where they do not (gone, or never theirs to see). It is
 * drawn, never written into the document: the chip keeps the label it was
 * stored with.
 */
export interface ReferenceState {
  access: boolean;
  label?: string;
  /** A task's, or of whatever else ends (an event that is over): done is drawn struck through, closed muted. */
  status?: 'open' | 'done' | 'closed';
}
