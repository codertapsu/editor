import type { Awareness } from 'y-protocols/awareness';
import type { Doc } from 'yjs';

/**
 * A shared document to edit (collaborationExtensions): the Y.Doc and the
 * name of its fragment, the provider whose awareness carries everyone's
 * caret, and who this person is to the others.
 */
export interface EditorCollaboration {
  doc: Doc;
  field: string;
  provider: { awareness: Awareness };
  user: { id: string; name: string; color: string };
  /**
   * Which making of the document this is, where the host may make it anew
   * from what it stored (a restored version, say): told with each comment's
   * place, which is another in a document made anew. Asked as it is needed.
   */
  version?: () => string | null | undefined;
}
