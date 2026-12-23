import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import type { IconName } from '../models/icon-name.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { composing } from './link-sheet.js';
import { SheetShell } from './sheet-shell.js';

/** How long typing pauses before the sheet searches: one search for a word, not one a letter. */
export const SHEET_SEARCH_DELAY_MS = 200;

/** One result the sheet lists: a task, a note or a person. */
export interface SheetResult {
  id: string;
  label: string;
  /** A second line: a task's project. */
  detail?: string;
  /** A person's picture; a coloured initial shows without one. */
  avatar?: string;
}

/** What the sheet searches, and what it is called. */
export interface ReferenceSheetRequest {
  /** Names the dialog, and heads it: "Link a task". */
  title: string;
  /** The search field's name, which its placeholder shows too: "Search tasks". */
  field: string;
  /** Each result's icon; none for people, who show their picture. */
  icon: IconName | null;
  /** The results for what is typed ('' as the sheet opens); `signal` aborts once a newer search replaces it. */
  search: (query: string, signal: AbortSignal) => Promise<SheetResult[]>;
}

interface ReferenceSheetProps {
  request: ReferenceSheetRequest;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Runs inside the tap, so the editor takes focus back there: on iOS, the keyboard returns. */
  onChoose: (result: SheetResult) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/** The initial shown for a person without a picture: the given name, last in Vietnamese. */
function initialOf(name: string): string {
  const words = name.trim().split(/\s+/u);

  return (words[words.length - 1] ?? '').charAt(0);
}

/**
 * A search for a chip, for people who type no trigger: "Link a task" and
 * "Link a note" in the "+" sheet and the "/" menu, and Change on a chip's
 * row. A field and its results: what the provider offers for nothing typed
 * (its recent items) as it opens, then what it finds once typing pauses,
 * each newer search aborting the one before. The list keeps what it shows
 * until the next answer, and "Nothing found" is said once a search for
 * something typed found nothing. One that failed, with no connection say,
 * says that instead, also as the sheet opens: typing on asks again. A tap on
 * a result chooses it; so does Enter for the first, once the list answers
 * what is typed.
 *
 * A modal dialog on SheetShell, riding the keyboard as the link sheet does:
 * focus starts in the field and stays inside (Tab wraps), and Escape, Close
 * and a tap outside close it. Each search is a sheet of its own (its key).
 */
export function ReferenceSheet({ request, container, onChoose, onClose, translate: t }: ReferenceSheetProps) {
  const [query, setQuery] = useState('');
  // The last answer, and what it was for: kept on screen until the next one.
  // Null results: that search failed.
  const [found, setFound] = useState<{ query: string; results: SheetResult[] | null } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const ids = useId();

  // Focus starts in the field, once the panel is there: inside the tap that
  // opened it, so a phone raises its keyboard.
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, []);

  // Nothing typed is asked at once (as it opens, or once the field is
  // cleared); anything else once typing pauses.
  useEffect(() => {
    const wanted = query.trim();
    const controller = new AbortController();
    const answer = (results: SheetResult[] | null) => {
      if (!controller.signal.aborted) {
        setFound({ query: wanted, results });
      }
    };
    const timer = setTimeout(
      () => {
        request.search(wanted, controller.signal).then(answer, () => answer(null));
      },
      wanted ? SHEET_SEARCH_DELAY_MS : 0,
    );

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, request]);

  const results = found?.results ?? [];
  const failed = found !== null && found.results === null;
  const nothing = found !== null && found.query !== '' && results.length === 0;

  // Enter takes the first result, once the list answers what is typed: until then it is an earlier search's.
  // Not while a keyboard is composing, where it commits the word.
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Enter' || composing(event)) {
      return;
    }
    event.preventDefault();
    const first = results[0];
    if (first && found?.query === query.trim()) {
      onChoose(first);
    }
  };

  return (
    <SheetShell title={request.title} container={container} keyboard onClose={onClose} translate={t}>
      {/* Named by a label, as every form field is; the placeholder shows the same words. */}
      <label className="zre-visually-hidden" htmlFor={`${ids}-search`}>
        {request.field}
      </label>
      <input
        ref={field}
        id={`${ids}-search`}
        className="zre-link-sheet__input zre-reference-sheet__search"
        type="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        aria-controls={`${ids}-list`}
        placeholder={request.field}
        value={query}
        onKeyDown={onKeyDown}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div id={`${ids}-list`} className="zre-reference-sheet__list" role="group" aria-label={request.title}>
        {results.map((result) => (
          <button
            key={result.id}
            type="button"
            className="zre-reference-sheet__option"
            onClick={() => onChoose(result)}>
            {request.icon ? (
              <span className="zre-suggest__icon" aria-hidden="true">
                <Icon name={request.icon} />
              </span>
            ) : result.avatar ? (
              <img className="zre-suggest__avatar" src={result.avatar} alt="" aria-hidden="true" />
            ) : (
              <span className="zre-suggest__avatar" aria-hidden="true">
                {initialOf(result.label)}
              </span>
            )}
            <span className="zre-reference-sheet__text">
              <span className="zre-reference-sheet__label">{result.label}</span>
              {result.detail && <span className="zre-reference-sheet__detail">{result.detail}</span>}
            </span>
          </button>
        ))}
      </div>
      {/* Always in the sheet, so a screen reader hears it as a search empties the list. */}
      <p className="zre-reference-sheet__empty" role="status">
        {failed
          ? t('rich-editor.reference-failed', "Couldn't search right now. Check your connection.")
          : nothing
            ? t('rich-editor.reference-none', 'Nothing found')
            : null}
      </p>
    </SheetShell>
  );
}
