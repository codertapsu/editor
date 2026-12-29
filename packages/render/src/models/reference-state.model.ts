import type { ReferencePicture } from './reference-picture.model.js';

/**
 * What a chip points at, as the reader may see it now (ReferenceStates.resolve):
 * its current label and status where they have access, and only
 * `access: false` where they do not (gone, or never theirs to see). It is
 * drawn, never written into the document: the chip keeps the label it was
 * stored with.
 */
export interface ReferenceState {
  access: boolean;
  label?: string;
  /** A task's, or of whatever else ends (an event that is over): done is drawn struck through, closed muted. */
  status?: 'open' | 'done' | 'closed';
  /**
   * A task made of a to-do in this very document (a to-do action's, say): the
   * to-do whose line it stands on and the task are done together from then
   * on. The box shows the task's status, and ticking it tells the provider
   * (editor-react's ReferenceProvider.setDone, without which this says nothing there). Answers are
   * kept by provider, so lend each document's editor a provider of its own.
   */
  own?: boolean;
  /**
   * What it looks like, drawn under its chip where that stands alone on its
   * line (ReferencePicture): a drawing's, say. Left out, or without access,
   * the chip is only its name.
   */
  picture?: ReferencePicture;
}
