import { useEffect, useRef } from 'react';

import type { CommentsSession } from '../editor/comments-session.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { CommentsList } from './comments-list.js';
import { SheetShell } from './sheet-shell.js';

interface CommentsSheetProps {
  session: CommentsSession;
  /** The whole screen, on a phone; else a dialog. */
  fullScreen: boolean;
  /** Where the sheet goes: the dialog the text sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Closes it, to look at this passage in the text. */
  onShow: (id: string) => void;
  /** Close, Escape or a tap outside: what was written and not sent is kept. */
  onClose: () => void;
  translate: EditorTranslate;
}

/** The comments over the text, on a phone and in a narrow window. */
export function CommentsSheet({ session, fullScreen, container, onShow, onClose, translate: t }: CommentsSheetProps) {
  const panel = useRef<HTMLDivElement>(null);

  // Into the sheet, unless a comment is begun: its composer takes the focus then.
  useEffect(() => {
    if (!session.view.get().writing) {
      panel.current?.querySelector<HTMLElement>('.zre-comments')?.focus({ preventScroll: true });
    }
  }, [session]);

  return (
    <SheetShell
      title={t('rich-editor.comments', 'Comments')}
      container={container}
      size={fullScreen ? 'full' : 'tall'}
      keyboard
      panelRef={panel}
      onClose={onClose}
      translate={t}>
      <CommentsList session={session} onShow={onShow} translate={t} />
    </SheetShell>
  );
}
