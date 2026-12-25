import type { KeptPassage } from '@codertapsu/editor-render/comments';
import type { JSONContent } from '@tiptap/core';

import type { CommentThread } from './comment-thread.model.js';
import type { MentionSource } from './mention-source.model.js';

/**
 * The comments on a document's passages, kept by the host (EditorHost.comments).
 * Each call but the last resolves with the thread as it is then, and rejects
 * where it could not be done: nothing is lost by that, and the panel says so,
 * never in the error's own words. An error whose name is `QuotaExceededError`
 * says that the document holds as many as it may; `NotAllowedError`, that
 * they may not do that any more.
 */
export interface CommentsProvider {
  /** Every thread, the settled ones too. `signal` aborts once a newer question replaces this one. */
  list(options: { signal: AbortSignal }): Promise<readonly CommentThread[]>;
  /** Begins a thread. Keep the passage as it is given: `anchor` is printable ASCII, at most 2,048 characters, `quote` at most 500. */
  begin(passage: KeptPassage, content: JSONContent): Promise<CommentThread>;
  /** Answers in a thread; one that was settled is open again. */
  answer(threadId: string, content: JSONContent): Promise<CommentThread>;
  change(threadId: string, commentId: string, content: JSONContent): Promise<CommentThread>;
  settle(threadId: string, resolved: boolean): Promise<CommentThread>;
  /** Deletes one comment. */
  removeComment(threadId: string, commentId: string): Promise<CommentThread | void>;
  /** Deletes a thread with everything in it. */
  removeThread(threadId: string): Promise<void>;
  /** Tells of a change by anybody, for the list to be asked for again: `changed` as often as there is one. Returns how to stop. */
  subscribe?(changed: () => void): () => void;
  /** Whom "@" lists in a comment. */
  mentions?: MentionSource;
}
