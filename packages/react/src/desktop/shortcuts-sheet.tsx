import { useEffect, useId, useRef, useState } from 'react';

import { applePlatform, formatKeys } from '../editor/key-names.js';
import { EDITOR_SHORTCUTS, SHORTCUT_GROUPS, shortcutMatches } from '../editor/shortcuts.js';
import { SheetShell } from '../mobile/sheet-shell.js';
import type { EditorShortcut } from '../models/editor-shortcut.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

interface ShortcutsSheetProps {
  open: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  onClose: () => void;
  translate: EditorTranslate;
}

/** The shortcuts of one action on a row, its chords and what is typed for it, as the table lists them. */
function rowsOf(shortcuts: readonly EditorShortcut[]): EditorShortcut[][] {
  const rows: EditorShortcut[][] = [];
  for (const shortcut of shortcuts) {
    const last = rows.at(-1);
    if (last?.[0]?.action === shortcut.action) {
      last.push(shortcut);
    } else {
      rows.push([shortcut]);
    }
  }

  return rows;
}

/**
 * The keyboard's shortcuts (More's "Keyboard shortcuts", or Mod-/ from the
 * text): every one of EDITOR_SHORTCUTS, by group, each action on a row with
 * its chords as this platform names them (formatKeys) and what is typed for
 * it ('**…**', '#' then Space). A search filters them as it is typed, by
 * name or by keys, accents and case aside (shortcutMatches); a status line
 * says when nothing matches. Focus starts in the search, and the list
 * scrolls under it, a stop of Tab of its own so the keys scroll it too.
 */
export function ShortcutsSheet({ open, container, onClose, translate: t }: ShortcutsSheetProps) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const ids = useId();

  useEffect(() => {
    if (open) {
      setQuery('');
      search.current?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const apple = applePlatform();
  const title = t('rich-editor.shortcuts', 'Keyboard shortcuts');
  const space = t('rich-editor.key-space', 'Space');
  const groups = SHORTCUT_GROUPS.map(({ group, label }) => ({
    group,
    name: t(...label),
    rows: rowsOf(
      EDITOR_SHORTCUTS.filter(
        (shortcut) => shortcut.group === group && shortcutMatches(shortcut, t(...shortcut.label), query, apple),
      ),
    ),
  })).filter(({ rows }) => rows.length > 0);

  return (
    <SheetShell title={title} container={container} keyboard onClose={onClose} translate={t}>
      {/* Named by a label, as every form field is; the placeholder shows the same words. */}
      <label className="zre-visually-hidden" htmlFor={`${ids}-search`}>
        {t('rich-editor.shortcuts-search', 'Search shortcuts')}
      </label>
      <input
        ref={search}
        id={`${ids}-search`}
        className="zre-link-sheet__input zre-shortcuts__search"
        type="search"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-controls={`${ids}-list`}
        placeholder={t('rich-editor.shortcuts-search', 'Search shortcuts')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div
        id={`${ids}-list`}
        className="zre-shortcuts zre-shortcuts--scroll"
        role="region"
        aria-label={title}
        tabIndex={0}>
        {groups.map(({ group, name, rows }) => (
          <div key={group} className="zre-shortcuts__group" role="group" aria-labelledby={`${ids}-${group}`}>
            <p id={`${ids}-${group}`} className="zre-shortcuts__name">
              {name}
            </p>
            <dl className="zre-shortcuts__list">
              {rows.map((row) => (
                <div key={row[0]?.action} className="zre-shortcuts__row" data-action={row[0]?.action}>
                  <dt>{row[0] ? t(...row[0].label) : null}</dt>
                  <dd className="zre-shortcuts__keys">
                    {row.flatMap((shortcut) =>
                      shortcut.keys.map((keys) =>
                        shortcut.typed ? (
                          <span key={keys} className="zre-shortcuts__typed">
                            <code>{keys.trimEnd()}</code>
                            {keys.endsWith(' ') && <kbd className="zre-key">{space}</kbd>}
                          </span>
                        ) : (
                          <kbd key={keys} className="zre-key">
                            {formatKeys(keys, apple)}
                          </kbd>
                        ),
                      ),
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {/* Always in the sheet, so a screen reader hears it as the search empties the list. */}
      <p className="zre-shortcuts__none" role="status">
        {groups.length === 0 ? t('rich-editor.shortcuts-none', 'No shortcut matches.') : null}
      </p>
    </SheetShell>
  );
}
