import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { COMMENTS_VI, CommentsSession } from './comments-chunk.js';
import { isOpen as isOpenThread } from './editor/comments-session.js';
import { PageMarks } from './editor/page-marks.js';
import { createStore } from './editor/store.js';
import { EditorHostProvider } from './editor-host.js';
import type { MountCommentsOptions } from './models/mount-comments-options.model.js';
import type { MountedComments } from './models/mounted-comments.model.js';
import { ReadComments } from './read-comments.js';
import { addEditorWords } from './rich-editor-i18n.js';

/** Mounts so far: each root gets its own prefix for the ids it makes. */
let mounts = 0;

/**
 * The comments on a document that a page shows in the read view, for readers
 * who may not edit it, or while nobody does: its commented passages are
 * marked in `root`, the element editor-render's markup was put in, a press on
 * one opens its thread, and words the reader selects can be commented on.
 * They are the same threads an editor of the document shows
 * (EditorHost.comments). Mount them once the markup is in, and wired
 * (enhanceRichContent); after it was drawn anew, call `refresh`.
 */
export function mountComments(root: HTMLElement, options: MountCommentsOptions): MountedComments {
  addEditorWords(COMMENTS_VI);
  const { provider, host = {}, onCount } = options;
  const container = options.container ?? root.ownerDocument.body;
  const shown = createStore(false);
  const read = (id: string | null) => {
    session.read(id);
    shown.set(true);
  };
  const marks = new PageMarks(root, read);
  const session = new CommentsSession(provider, marks);
  let told: number | null = null;
  const tell = () => {
    const { threads } = session.store.state.get();
    const count = threads?.filter(isOpenThread).length ?? null;
    if (count !== null && count !== told) {
      told = count;
      onCount?.(count);
    }
  };
  const stop = session.store.state.subscribe(tell);
  const element = container.appendChild(root.ownerDocument.createElement('div'));
  // No box of its own: what is in it lies over the page, and the page's layout is not to change for it.
  element.style.display = 'contents';
  const drawn = createRoot(element, { identifierPrefix: `zrc${++mounts}-` });
  drawn.render(
    createElement(EditorHostProvider, { host }, createElement(ReadComments, { session, isOpen: shown, container })),
  );

  return {
    open: (id) => read(id ?? null),
    refresh: () => marks.refresh(),
    destroy: () => {
      stop();
      drawn.unmount();
      element.remove();
      session.destroy();
    },
  };
}
