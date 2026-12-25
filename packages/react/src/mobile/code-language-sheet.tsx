import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { CODE_LANGUAGES, codeLanguage } from '@codertapsu/editor-render';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { swallowEscapeKeyup, wrapTab } from './insert-sheet.js';
import { followVisibleViewport } from './keyboard.js';
import { composing } from './link-sheet.js';
import { useFollower } from './use-follower.js';

/** The languages by name, as the sheet lists them after Plain text. */
const BY_NAME = [...CODE_LANGUAGES].sort((a, b) => a.label.localeCompare(b.label, 'en'));

/** Text to match a search against: lower case, without diacritics ("Văn bản" is "van ban"). */
const searchable = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

interface CodeLanguageSheetProps {
  open: boolean;
  /** The code block's stored language; empty for Plain. */
  current: string;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Touch: focus starts on the current language, keeping the keyboard down; else in the search. */
  coarse: boolean;
  /** Runs inside the tap, so the editor takes focus back there: null is Plain. */
  onChoose: (language: string | null) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * A code block's language: Plain text, then the 28 by name, filtered by a
 * search (case and diacritics ignored; Enter takes the first match). The
 * current one is pressed. A stored language not in the list matches none.
 *
 * A modal dialog, as the color sheet is: focus stays inside (Tab wraps), and
 * Escape, Close and a tap outside close it. Its search keeps the keyboard up
 * once tapped, so the sheet rides on it as the link sheet does.
 */
export function CodeLanguageSheet({
  open,
  current,
  container,
  coarse,
  onChoose,
  onClose,
  translate: t,
}: CodeLanguageSheetProps) {
  const [query, setQuery] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const follower = useFollower(followVisibleViewport);
  const search = useRef<HTMLInputElement>(null);
  const ids = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery('');
    if (!coarse) {
      search.current?.focus({ preventScroll: true });

      return;
    }
    const option =
      panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      panel.current?.querySelector<HTMLElement>('.zre-language-sheet__option');
    option?.focus({ preventScroll: true });
    option?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening: the same sheet keeps its focus while the search filters
  }, [open]);

  if (!open) {
    return null;
  }

  const title = t('rich-editor.code-language-title', 'Code language');
  const plain = t('rich-editor.code-plain', 'Plain text');
  const chosen = current.trim() ? (codeLanguage(current)?.id ?? undefined) : null;
  const options: { id: string | null; label: string }[] = [{ id: null, label: plain }, ...BY_NAME];
  const wanted = searchable(query.trim());
  const matches = wanted
    ? options.filter(({ id, label }) => searchable(label).includes(wanted) || (id ?? '').includes(wanted))
    : options;

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      swallowEscapeKeyup();
      onClose();

      return;
    }
    wrapTab(event, panel.current);
  };
  const onSearchKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Enter' || composing(event)) {
      return;
    }
    event.preventDefault();
    if (matches[0]) {
      onChoose(matches[0].id);
    }
  };

  return createPortal(
    <div
      ref={follower}
      className="zre-sheet zre-sheet--keyboard"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={onKeyDown}>
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={onClose} />
      <div ref={panel} className="zre-sheet__panel zre-language-sheet">
        <div className="zre-sheet__header">
          <strong className="zre-sheet__title">{title}</strong>
          <button type="button" className="zre-sheet__close" onClick={onClose}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        {/* Named by a label, as every form field is; the placeholder shows the same words. */}
        <label className="zre-visually-hidden" htmlFor={`${ids}-search`}>
          {t('rich-editor.code-language-search', 'Search languages')}
        </label>
        <input
          ref={search}
          id={`${ids}-search`}
          className="zre-link-sheet__input zre-language-sheet__search"
          type="search"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-controls={`${ids}-list`}
          placeholder={t('rich-editor.code-language-search', 'Search languages')}
          value={query}
          onKeyDown={onSearchKeyDown}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div id={`${ids}-list`} className="zre-language-sheet__list" role="group" aria-label={title}>
          {matches.map(({ id, label }) => (
            <button
              key={id ?? ''}
              type="button"
              className="zre-language-sheet__option"
              aria-pressed={id === chosen}
              onClick={() => onChoose(id)}>
              <span>{label}</span>
              {id === chosen && <Icon name="check" />}
            </button>
          ))}
        </div>
        {/* Always in the sheet, so a screen reader hears it as the search empties the list. */}
        <p className="zre-language-sheet__empty" role="status">
          {matches.length === 0 ? t('rich-editor.code-language-none', 'No language matches.') : null}
        </p>
      </div>
    </div>,
    container,
  );
}
