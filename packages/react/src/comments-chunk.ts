/**
 * What the comments on a note's passages need where the host lends them
 * (EditorHost.comments): the threads as the host keeps them, their passages
 * marked in the text, and the list, beside the text or in a sheet. A chunk of
 * its own, which useComments loads with the first such note. It only
 * re-exports: its Vietnamese goes by an export too (addEditorWords says why).
 */
export { CommentsPanel } from './desktop/comments-panel.js';
export { CommentPlaces } from './editor/comment-places.js';
export { CommentsSession } from './editor/comments-session.js';
export { COMMENTS_VI } from './i18n/comments-vi.js';
export { CommentsSheet } from './mobile/comments-sheet.js';
