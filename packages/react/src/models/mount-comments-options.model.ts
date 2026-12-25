import type { CommentsProvider } from './comments-provider.model.js';
import type { EditorHost } from './editor-host.model.js';

/** What mountComments takes. */
export interface MountCommentsOptions {
  /** The comments, as the host keeps them: the same object for as long as the document is on the page. */
  provider: CommentsProvider;
  /** What the page lends a comment's editor, as it does any other: the reader's language, uploads, storage. */
  host?: EditorHost;
  /** Where the sheet and the button go; <body> when left out. */
  container?: HTMLElement;
  /** Told how many threads are open, now and each time that changes: for a button of the page's own. */
  onCount?: (open: number) => void;
}
