import type { DraftOffer } from '../models/draft-offer.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { keepFocus } from './dock-button.js';

interface DraftOfferBarProps {
  offer: DraftOffer;
  /** The id of its words: the editor names them as its description while the offer stands. */
  textId: string;
  /** Whether the editor has focus now, to keep it there after Restore. */
  editorFocused: () => boolean;
  translate: EditorTranslate;
}

/**
 * "You have an unsaved draft. Restore · Discard" above the text, while an
 * editor that holds other words offers a draft (RichEditorProps.draft). It
 * stands until it is answered: in the page's flow, not over it, so it
 * covers nothing on a phone, and out of the notices under the editor,
 * which others take over. A press moves no focus (keepFocus), so the
 * keyboard stays as it was; Restore gives the editor focus back only if it
 * had it, or the button was reached with Tab. 44 px targets.
 */
export function DraftOfferBar({ offer, textId, editorFocused, translate: t }: DraftOfferBarProps) {
  return (
    <div className="zre-draft-offer" role="group" aria-labelledby={textId}>
      <p id={textId} className="zre-draft-offer__text">
        {t('rich-editor.draft-found', 'You have an unsaved draft.')}
      </p>
      <button
        type="button"
        className="zre-undo"
        {...keepFocus}
        onClick={(event) =>
          offer.restore({ refocus: editorFocused() || document.activeElement === event.currentTarget })
        }>
        {t('rich-editor.draft-restore', 'Restore')}
      </button>
      <button type="button" className="zre-undo" {...keepFocus} onClick={offer.discard}>
        {t('rich-editor.draft-discard', 'Discard')}
      </button>
    </div>
  );
}
