import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Selection } from '@tiptap/pm/state';

import type { TrackedChanges } from '../editor/track-changes.js';

/**
 * What AI help works on (use-ai.tsx), taken as its button is pressed: the
 * document as it was then, and the selection's range in it, or the whole
 * document (`whole`: "/", or no selection). Every change made from then on,
 * this person's or a collaborator's, is followed (`changes`), so that the
 * range is found again when the answer goes in, until the sheet closes.
 */
export interface AiTarget {
  doc: ProseMirrorNode;
  from: number;
  to: number;
  whole: boolean;
  /**
   * The selection itself, in `doc`: two or more of a table's cells are
   * sent together (aiInput), while its range is the last one pressed's.
   */
  selection: Selection;
  changes: TrackedChanges;
}
