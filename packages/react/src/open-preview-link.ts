import type { MouseEvent as ReactMouseEvent } from 'react';

import { linkTarget } from './editor/link.js';
import { downloadName } from './editor/media.js';
import type { EditorHost } from './models/editor-host.model.js';

/** What is drawn as the read view draws it, in a sheet or a panel: never the editor's own text. */
const LINK = ':is(.zre-sheet, .zre-comments) .zdoc:not(.zre__doc) a[href]';

/**
 * A press on a link of a preview (a version, a template, an answer of AI
 * help, a comment): it opens the way the page opens links
 * (EditorHost.openUrl), as the editor's own do. One with a key held, and
 * every one without a host's way, is the browser's.
 */
export function openPreviewLink(event: ReactMouseEvent, openUrl: EditorHost['openUrl'] | null): void {
  const { target } = event;
  const link = target instanceof Element ? target.closest<HTMLAnchorElement>(LINK) : null;
  if (!link || !openUrl || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
    return;
  }
  event.preventDefault();
  if (link.classList.contains('zdoc-file')) {
    openUrl(link.href, 'file', downloadName(link.getAttribute('download'), 'file'));

    return;
  }
  const to = linkTarget(link.href);
  if (to) {
    openUrl(to.href, 'link');
  }
}
