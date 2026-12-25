import { type KeyboardEvent as ReactKeyboardEvent, useRef } from 'react';

import type { CommentsSession } from '../editor/comments-session.js';
import { CommentsList } from '../mobile/comments-list.js';
import { keepFocus } from '../mobile/dock-button.js';
import { listOpenAt } from '../mobile/insert-sheet.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

interface CommentsPanelProps {
  session: CommentsSession;
  /** Close; `inside`: focus was in the panel, and goes back to the text. */
  onClose: (inside: boolean) => void;
  translate: EditorTranslate;
}

/**
 * The comments beside the text, on an editor wide enough with a mouse
 * (useComments): a landmark of its own, sticky as the page scrolls, after the
 * text in the order of Tab. The text can be written in while it is there.
 * Escape goes back to it: what was written and not sent is kept.
 */
export function CommentsPanel({ session, onClose, translate: t }: CommentsPanelProps) {
  const panel = useRef<HTMLElement>(null);
  const name = t('rich-editor.comments', 'Comments');
  // A composer's own Escape comes first, for its list of people.
  const listOpen = useRef(false);
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape' && !listOpen.current) {
      event.preventDefault();
      onClose(true);
    }
  };

  return (
    <aside
      ref={panel}
      className="zre-comments-panel"
      aria-label={name}
      onKeyDownCapture={(event) => {
        listOpen.current = listOpenAt(event.target);
      }}
      onKeyDown={onKeyDown}>
      <div className="zre-outline__frame">
        <div className="zre-outline__header">
          <strong className="zre-outline__title">{name}</strong>
          <button
            type="button"
            className="zre-outline__close"
            aria-label={t('rich-editor.comments-close', 'Close comments')}
            {...keepFocus}
            onClick={() => onClose(Boolean(panel.current?.contains(document.activeElement)))}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        <CommentsList session={session} onShow={(id) => session.marks.reveal(id)} translate={t} />
      </div>
    </aside>
  );
}
