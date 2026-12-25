import type { KeptPassage } from '@codertapsu/editor-render/comments';
import { useEffect, useState } from 'react';

import type { CommentsSession } from './editor/comments-session.js';
import { type Store, useStore } from './editor/store.js';
import { useEditorHost } from './editor-host.js';
import { CommentsSheet } from './mobile/comments-sheet.js';
import { Icon, keepFocus } from './mobile/dock-button.js';
import { useViewportMetrics } from './mobile/use-viewport.js';
import { openPreviewLink } from './open-preview-link.js';
import { useEditorI18n } from './rich-editor-i18n.js';

/** A selection is read once it rests, so that the button does not run after a finger. */
const RESTS_MS = 250;
/** Between the selection and the button: a phone's own handles hang there. */
const BELOW = 28;
/** The button's height, and the least room between it and the screen's edges. */
const HIGH = 44;
const EDGE = 8;

interface Offer {
  passage: KeptPassage;
  /** The middle of the selection, across; and where the button's top goes. */
  middle: number;
  top: number;
}

const within = (value: number, least: number, most: number): number => Math.max(least, Math.min(value, most));

interface ReadCommentsProps {
  session: CommentsSession;
  isOpen: Store<boolean>;
  container: HTMLElement;
}

/**
 * The comments on a read view: a button under the words a reader selects, to
 * comment on them, and the sheet with the threads.
 */
export function ReadComments({ session, isOpen, container }: ReadCommentsProps) {
  const t = useEditorI18n();
  const { openUrl } = useEditorHost();
  const open = useStore(isOpen);
  const { coarsePointer } = useViewportMetrics();
  const [offer, setOffer] = useState<Offer | null>(null);

  useEffect(() => {
    if (open) {
      setOffer(null);

      return undefined;
    }
    const doc = container.ownerDocument;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      // Kept as it is read: a finger on the button may take the selection away.
      const passage = session.marks.selected();
      const box = passage ? doc.getSelection()?.getRangeAt(0).getBoundingClientRect() : null;
      const view = doc.defaultView ?? window;
      setOffer(
        passage && box
          ? {
              passage,
              middle: box.left + box.width / 2,
              top: within(box.bottom + BELOW, EDGE, view.innerHeight - HIGH - EDGE),
            }
          : null,
      );
    };
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, RESTS_MS);
    };
    // What was selected before this was there, too.
    later();
    doc.addEventListener('selectionchange', later);
    doc.addEventListener('scroll', later, { capture: true, passive: true });

    return () => {
      clearTimeout(timer);
      doc.removeEventListener('selectionchange', later);
      doc.removeEventListener('scroll', later, { capture: true });
    };
  }, [session, container, open]);

  return (
    // A press in the sheet, which React brings here too: a comment's links open the way the page opens links.
    <div style={{ display: 'contents' }} onClick={(event) => openPreviewLink(event, openUrl ?? null)}>
      {offer && !open && (
        <button
          // As wide as its words are in the reader's language: known once it is drawn.
          ref={(button) => {
            if (button) {
              const half = button.offsetWidth / 2 + EDGE;
              const { innerWidth } = button.ownerDocument.defaultView ?? window;
              button.style.left = `${within(offer.middle, half, innerWidth - half)}px`;
            }
          }}
          type="button"
          className="zre-comments-offer"
          style={{ top: offer.top }}
          {...keepFocus}
          onClick={() => {
            session.begin(offer.passage);
            isOpen.set(true);
          }}>
          <Icon name="add_comment" />
          {t('rich-editor.comment', 'Comment')}
        </button>
      )}
      {open && (
        <CommentsSheet
          session={session}
          fullScreen={coarsePointer}
          container={container}
          onShow={(id) => {
            isOpen.set(false);
            session.marks.reveal(id);
          }}
          onClose={() => {
            isOpen.set(false);
            session.read(null);
          }}
          translate={t}
        />
      )}
    </div>
  );
}
