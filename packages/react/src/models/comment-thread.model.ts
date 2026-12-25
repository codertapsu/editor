import type { KeptPassage } from '@codertapsu/editor-render/comments';

/** Whoever wrote a comment, or settled a thread. */
export interface CommentPerson {
  id: string;
  name: string;
  avatar?: string | null;
}

/** One comment: what somebody wrote, and what the reader may do with it. */
export interface PassageComment {
  id: string;
  /** Null for somebody who is no longer there. */
  author: CommentPerson | null;
  /** As it was stored: a document, or anything an editor reads. */
  content: unknown;
  /** ISO 8601, or epoch milliseconds. */
  createdAt: string | number;
  editedAt?: string | number | null;
  canEdit?: boolean;
  canDelete?: boolean;
}

/**
 * What was said of one passage: the first comment began it. The passage is
 * kept with it (`anchor`, `quote`), never in the document, so that somebody
 * who may only read that can comment on it.
 */
export interface CommentThread extends KeptPassage {
  id: string;
  /** Oldest first. */
  comments: readonly PassageComment[];
  /** When it was settled; null while it is open. */
  resolvedAt?: string | number | null;
  canResolve?: boolean;
  /** The whole of it, the first comment with it. */
  canDelete?: boolean;
}
