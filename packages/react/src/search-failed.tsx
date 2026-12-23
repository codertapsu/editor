import { type Store, useStore } from './editor/store.js';
import type { SuggestionMenu } from './models/suggestion-menu.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

interface SearchFailedProps {
  menu: Store<SuggestionMenu>;
  /** Whether the editor draws its list now, and with it the line that says the same. */
  drawn: boolean;
  translate: EditorTranslate;
}

/**
 * Tells a screen reader that "#" or "[[" could not search: the line in the
 * list's place is for the eye (mobile/suggestion-list.tsx). Always in the
 * page, as the notice is, so that its words are heard as they come: a status
 * that comes with them may go unheard.
 */
export function SearchFailed({ menu, drawn, translate: t }: SearchFailedProps) {
  const { open, failed } = useStore(menu);

  return (
    <span className="zre-visually-hidden" role="status">
      {drawn && open && failed
        ? t('rich-editor.reference-failed', "Couldn't search right now. Check your connection.")
        : null}
    </span>
  );
}
