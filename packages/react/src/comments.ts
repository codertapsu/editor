// A separate entry, for a page that shows a document without an editor: the comments on it, with what a comment is
// written in. An editor has them by itself (EditorHost.comments).
export type { CommentPerson, CommentThread, PassageComment } from './models/comment-thread.model.js';
export type { CommentsProvider } from './models/comments-provider.model.js';
export type { MountCommentsOptions } from './models/mount-comments-options.model.js';
export type { MountedComments } from './models/mounted-comments.model.js';
export { mountComments } from './mount-comments.js';
