import { docToDisplayHtml, richContentTexts } from '@codertapsu/editor-render';
import type { JSONContent } from '@tiptap/core';
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { historyDays, type HistoryRow, MAX_HISTORY_NAME } from '../editor/history-list.js';
import { dateLocale } from '../editor/host-times.js';
import { useEditorHost } from '../editor-host.js';
import type { HistoryEntry } from '../models/history-entry.model.js';
import type { HistoryProvider } from '../models/history-provider.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';
import { atSchema, editorPlainText, isRestorable, readEditorContent } from '../rich-editor-value.js';

import { composing } from './link-sheet.js';
import { SheetShell } from './sheet-shell.js';

/**
 * Version history's own Vietnamese, which comes with this chunk: the code
 * that loads it (use-version-history.ts) adds it to the editor's words as it
 * comes, before the sheet draws. Exported, so that it goes by a value the
 * app takes from the chunk, which no build drops (addEditorWords says why).
 */
export { HISTORY_VI } from '../i18n/history-vi.js';

/**
 * What became of a restore (HistorySheet's onRestore). After 'restored' the
 * sheet has closed; otherwise nothing was restored, and the sheet says why:
 * the version was saved for a newer schema than the editor may write
 * ('newer'), the document as it was could not be kept first ('not-kept'),
 * the editor took no edits by then ('not-editable'), or the version would
 * not go in ('failed'). 'cancelled': the sheet closed while the document was
 * being kept, and says nothing.
 */
export type HistoryRestoreResult = 'restored' | 'newer' | 'not-kept' | 'not-editable' | 'failed' | 'cancelled';

/** What the sheet shows: the list, the form that saves a version, or the version picked, read-only. */
type View = { kind: 'list' } | { kind: 'save' } | { kind: 'version'; entry: HistoryEntry; when: string; about: string };

/** The list's request: under way, failed, or answered, with the moment it was (Today is that day). */
type Versions =
  { state: 'loading' } | { state: 'failed' } | { state: 'loaded'; entries: readonly HistoryEntry[]; now: Date };

/**
 * The picked version's request, by the version's id: under way, failed, or
 * the stored value, its document as this build reads it, and the schema the
 * value says it was saved for, with whether that is newer than this build's
 * (readEditorContent).
 */
type Version =
  | { id: string; state: 'loading' | 'failed' }
  | { id: string; state: 'loaded'; value: unknown; doc: JSONContent; schema: number | null; newer: boolean };

/** A call to the host, its throw a rejection: a host's mistake reads as a failed request, and never breaks the sheet. */
function ask<T>(call: () => Promise<T>): Promise<T> {
  try {
    return Promise.resolve(call());
  } catch (error) {
    return Promise.reject(error);
  }
}

interface HistorySheetProps {
  open: boolean;
  /** The host's versions of the note (EditorHost.history). */
  provider: HistoryProvider;
  /** Whether the editor takes edits now: only then are "Restore this version" and "Save this version" offered. */
  editable: boolean;
  /** The newest schema the editor may write now: a version shows as a restore would put it in. */
  allowed: () => number;
  /** The whole screen (on a phone, where the dock sits on the keyboard); else a large dialog. */
  fullScreen: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Puts a version's stored value in the editor: the sheet closes once it is in (HistoryRestoreResult). */
  onRestore: (value: unknown) => Promise<HistoryRestoreResult>;
  /** Close, Escape or a tap outside. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * Version history (EditorHost.history): the versions the host keeps, by
 * day, newest first, each a button with its time, its author and why it was
 * kept. A version picked shows read-only, drawn as the read view draws it,
 * with Copy text, and Restore while the editor takes edits; Back returns to
 * the list. A version saved for a newer schema than the editor may write
 * has no Restore, and a line above it says why. "Save this version", in the
 * header while the editor takes edits and the host can keep one, asks for
 * an optional name first.
 *
 * Each request is made when it is needed, and aborted once it is not: the
 * list's when the sheet closes, a version's when Back or Close leaves it. An
 * answer that comes after that is dropped. A modal dialog (SheetShell): the
 * whole screen on a phone, a large dialog elsewhere; focus goes into the
 * view shown, and back to the version's row from its view.
 */
export function HistorySheet({
  open,
  provider,
  editable,
  allowed,
  fullScreen,
  container,
  onRestore,
  onClose,
  translate: t,
}: HistorySheetProps) {
  const host = useEditorHost();
  const ids = useId();
  const body = useRef<HTMLDivElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  // Each opening and closing starts anew: what a request or a save answers
  // after that is about a sheet that is gone, and is dropped.
  const session = useRef(0);
  // The version whose row takes focus again, once Back returns to the list.
  const returnTo = useRef<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [versions, setVersions] = useState<Versions>({ state: 'loading' });
  // Raised to ask for the list again (Try again, a version saved), or for the version (Try again).
  const [listing, setListing] = useState(0);
  const [loading, setLoading] = useState(0);
  const [version, setVersion] = useState<Version | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'saving' | 'restoring' | null>(null);
  // What the sheet says of what was just done: copied, saved, or why nothing was restored.
  const [status, setStatus] = useState('');

  const canSave = editable && typeof provider.checkpoint === 'function';
  const picked = open && view.kind === 'version' ? view.entry.id : null;
  const locale = dateLocale(host.i18n?.locale());

  // Closed, the sheet forgets what it showed: the next opening starts from
  // the list, under way, with nothing of the last one showing meanwhile.
  useEffect(() => {
    session.current += 1;
    setView({ kind: 'list' });
    setVersions({ state: 'loading' });
    setVersion(null);
    setName('');
    setBusy(null);
    setStatus('');
  }, [open]);

  // The list, whenever the sheet opens or asks again.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const request = new AbortController();
    setVersions({ state: 'loading' });
    ask(() => provider.list({ signal: request.signal })).then(
      (entries) => {
        if (!request.signal.aborted) {
          setVersions(
            Array.isArray(entries)
              ? { state: 'loaded', entries: entries.filter((entry) => typeof entry?.id === 'string'), now: new Date() }
              : { state: 'failed' },
          );
        }
      },
      () => {
        if (!request.signal.aborted) {
          setVersions({ state: 'failed' });
        }
      },
    );

    return () => request.abort();
  }, [open, provider, listing]);

  // The version picked, while its view shows.
  useEffect(() => {
    if (picked === null) {
      return undefined;
    }
    const request = new AbortController();
    setVersion({ id: picked, state: 'loading' });
    ask(() => provider.load(picked, { signal: request.signal })).then(
      (value) => {
        if (!request.signal.aborted) {
          const { doc, schema, newer } = readEditorContent(value);
          setVersion({ id: picked, state: 'loaded', value, doc, schema, newer });
        }
      },
      () => {
        if (!request.signal.aborted) {
          setVersion({ id: picked, state: 'failed' });
        }
      },
    );

    return () => request.abort();
  }, [picked, provider, loading]);

  // Saving needs an editor that takes edits: once it takes none, the form goes.
  useEffect(() => {
    if (view.kind === 'save' && !canSave) {
      setView({ kind: 'list' });
    }
  }, [view, canSave]);

  // Focus into the view shown: the form's field, the row of the version just
  // left (Back), or the view itself, read from its top.
  useEffect(() => {
    if (!open) {
      return;
    }
    const left = returnTo.current;
    returnTo.current = null;
    if (view.kind === 'save') {
      nameField.current?.focus({ preventScroll: true });

      return;
    }
    const row = Array.from(body.current?.querySelectorAll<HTMLElement>('[data-version]') ?? []).find(
      (each) => left !== null && each.dataset['version'] === left,
    );
    (row ?? body.current)?.focus({ preventScroll: !row });
  }, [open, view]);

  const days = useMemo(
    () => (versions.state === 'loaded' ? historyDays(versions.entries, versions.now, locale, t) : []),
    [versions, locale, t],
  );
  const shown = version && version.id === picked ? version : null;
  const ceiling = allowed();
  // A version saved for a newer schema than this build's, or than the editor
  // may write now, is shown and copied, never restored: the editor would lose
  // what this build does not know of it, or write what the others on the note
  // cannot read. A host may stamp each version no lower than the note's own
  // schema, so a reader on an older one takes the version read-only, as it
  // takes the note.
  const restorable = shown?.state === 'loaded' && isRestorable(shown, ceiling);
  const texts = useMemo(() => richContentTexts(t), [t]);
  // The version as the read view draws it: at the schema a restore would write
  // it in, or, with no restore, as this build reads it.
  const html = useMemo(
    () =>
      shown?.state === 'loaded'
        ? docToDisplayHtml(restorable ? atSchema(shown.doc, ceiling) : shown.doc, undefined, texts)
        : '',
    [shown, restorable, ceiling, texts],
  );

  if (!open) {
    return null;
  }

  const newerLine = t(
    'rich-editor.history-newer',
    'This version was saved by a newer version of the editor. You can look at it and copy its text here, but not restore it.',
  );

  const pick = (row: HistoryRow, day: string) => {
    setStatus('');
    setView({
      kind: 'version',
      entry: row.entry,
      when: day ? t('rich-editor.history-when', '{{ day }} at {{ time }}', { day, time: row.time }) : row.time,
      about: row.about,
    });
  };
  const back = () => {
    returnTo.current = view.kind === 'version' ? view.entry.id : null;
    setStatus('');
    setView({ kind: 'list' });
  };

  // The editor checks again, after the host has kept the document as it is.
  const restore = () => {
    if (busy || !editable || !restorable || shown?.state !== 'loaded') {
      return;
    }
    const mine = session.current;
    setBusy('restoring');
    setStatus('');
    const settle = (result: HistoryRestoreResult) => {
      if (session.current !== mine) {
        return;
      }
      setBusy(null);
      if (result === 'newer') {
        // The editor may write less than it did when the sheet drew: Restore
        // goes as the sheet draws again, so focus moves to Copy first.
        setStatus(newerLine);
        copyButton.current?.focus();
      } else if (result === 'not-kept') {
        setStatus(
          t(
            'rich-editor.history-not-kept',
            "Couldn't save the current version first, so nothing was restored. Try again.",
          ),
        );
      } else if (result === 'not-editable') {
        setStatus(t('rich-editor.not-editable-now', "This can't be edited right now."));
      } else if (result === 'failed') {
        setStatus(t('rich-editor.history-restore-failed', "Couldn't restore this version."));
      }
    };
    onRestore(shown.value).then(settle, () => settle('failed'));
  };

  // Inside the tap: a WebView lets a page write the clipboard only then.
  const copy = () => {
    if (shown?.state !== 'loaded') {
      return;
    }
    const mine = session.current;
    const say = (text: string) => {
      if (session.current === mine) {
        setStatus(text);
      }
    };
    const copied =
      navigator.clipboard?.writeText(editorPlainText(shown.doc)) ?? Promise.reject(new Error('No clipboard'));
    copied.then(
      () => say(t('rich-editor.history-copied', 'Text copied.')),
      () => say(t('rich-editor.history-copy-failed', "Couldn't copy the text. Select it and copy it yourself.")),
    );
  };

  // The document as it is now, kept by the host under the name given, if any.
  const save = (event: FormEvent) => {
    event.preventDefault();
    const checkpoint = provider.checkpoint?.bind(provider);
    if (busy || !canSave || !checkpoint) {
      return;
    }
    const mine = session.current;
    const given = Array.from(name.trim()).slice(0, MAX_HISTORY_NAME).join('');
    setBusy('saving');
    setStatus('');
    ask(() => checkpoint({ name: given || undefined, reason: 'manual' })).then(
      () => {
        if (session.current === mine) {
          setBusy(null);
          setName('');
          setView({ kind: 'list' });
          setListing((count) => count + 1);
          setStatus(t('rich-editor.history-saved', 'Version saved.'));
        }
      },
      () => {
        if (session.current === mine) {
          setBusy(null);
          setStatus(t('rich-editor.history-save-failed', "Couldn't save this version. Try again."));
        }
      },
    );
  };
  // The Enter that commits a keyboard's word must not save the name before the word is in it.
  const onNameKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Enter' && composing(event)) {
      event.preventDefault();
    }
  };

  const retry = (again: () => void) => (
    <button type="button" className="zre-history__retry" onClick={again}>
      {t('rich-editor.history-retry', 'Try again')}
    </button>
  );

  const list = () => {
    if (versions.state === 'loading') {
      return <p className="zre-history__message">{t('rich-editor.history-loading', 'Loading versions…')}</p>;
    }
    if (versions.state === 'failed') {
      return (
        <div className="zre-history__message">
          <p role="alert">{t('rich-editor.history-load-failed', "Couldn't load the versions.")}</p>
          {retry(() => setListing((count) => count + 1))}
        </div>
      );
    }
    if (days.length === 0) {
      return <p className="zre-history__message">{t('rich-editor.history-empty', 'No versions yet.')}</p>;
    }

    return days.map((day, index) => (
      <section key={`${index}-${day.label}`} className="zre-history__day">
        {day.label && <h3 className="zre-history__date">{day.label}</h3>}
        <ul className="zre-history__list">
          {day.rows.map((row) => (
            <li key={row.entry.id}>
              <button
                type="button"
                className="zre-history__row"
                data-version={row.entry.id}
                onClick={() => pick(row, day.label)}>
                <span className="zre-history__time">{row.time}</span>{' '}
                {row.about && <span className="zre-history__about">{row.about}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    ));
  };

  const form = () => (
    <form className="zre-link-sheet zre-history__form" noValidate onSubmit={save}>
      <label className="zre-link-sheet__field" htmlFor={`${ids}-name`}>
        {t('rich-editor.history-name', 'Name (optional)')}
      </label>
      <input
        ref={nameField}
        id={`${ids}-name`}
        className="zre-link-sheet__input"
        type="text"
        maxLength={MAX_HISTORY_NAME}
        enterKeyHint="done"
        value={name}
        aria-describedby={`${ids}-hint`}
        onKeyDown={onNameKeyDown}
        onChange={(event) => setName(event.target.value)}
      />
      <p id={`${ids}-hint`} className="zre-text-sheet__hint">
        {t('rich-editor.history-name-hint', 'Up to {{ count }} characters.', { count: MAX_HISTORY_NAME })}
      </p>
      <div className="zre-link-sheet__actions">
        <button type="submit" className="zre-link-sheet__apply" aria-disabled={busy === 'saving' || undefined}>
          {busy === 'saving'
            ? t('rich-editor.history-saving', 'Saving…')
            : t('rich-editor.history-save-submit', 'Save')}
        </button>
      </div>
    </form>
  );

  const preview = (about: string) => {
    if (!shown || shown.state === 'loading') {
      return (
        <p className="zre-history__message">{t('rich-editor.history-version-loading', 'Loading this version…')}</p>
      );
    }
    if (shown.state === 'failed') {
      return (
        <div className="zre-history__message">
          <p role="alert">{t('rich-editor.history-version-failed', "Couldn't load this version.")}</p>
          {retry(() => setLoading((count) => count + 1))}
        </div>
      );
    }

    return (
      <>
        {about && <p className="zre-history__about">{about}</p>}
        {!restorable && <p className="zre-history__newer">{newerLine}</p>}
        {/* The renderer's markup alone goes in as HTML: docToDisplayHtml escapes every
            text and attribute it writes, and checks every address again, which is the
            only reason it may. Nothing of the host's (a version's value, its name, its
            author) ever goes in as HTML: those are text. */}
        <div className="zdoc-view zre-history__preview">
          <div className="zdoc" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      </>
    );
  };

  const loadingNow =
    (view.kind === 'list' && versions.state === 'loading') ||
    (view.kind === 'version' && (!shown || shown.state === 'loading'));

  return (
    <SheetShell
      title={t('rich-editor.history-title', 'Version history')}
      container={container}
      size={fullScreen ? 'full' : 'large'}
      keyboard
      onBack={view.kind === 'list' ? undefined : back}
      actions={
        view.kind === 'list' && canSave ? (
          <button
            type="button"
            className="zre-history__save"
            onClick={() => {
              setStatus('');
              setView({ kind: 'save' });
            }}>
            {t('rich-editor.history-save', 'Save this version')}
          </button>
        ) : undefined
      }
      onClose={onClose}
      translate={t}>
      <div ref={body} className="zre-history__body" tabIndex={-1} aria-busy={loadingNow || undefined}>
        {view.kind === 'version' && <h3 className="zre-history__heading">{view.when}</h3>}
        {view.kind === 'save' && (
          <h3 className="zre-history__heading">{t('rich-editor.history-save', 'Save this version')}</h3>
        )}
        {view.kind === 'list' && list()}
        {view.kind === 'save' && form()}
        {view.kind === 'version' && preview(view.about)}
      </div>
      {/* Always in the page, so a screen reader hears each change. */}
      <p className="zre-history__status" role="status">
        {status}
      </p>
      {view.kind === 'version' && shown?.state === 'loaded' && (
        <div className="zre-history__actions">
          <button ref={copyButton} type="button" className="zre-history__copy" onClick={copy}>
            {t('rich-editor.history-copy', 'Copy text')}
          </button>
          {editable && restorable && (
            <button
              type="button"
              className="zre-history__restore"
              aria-disabled={busy === 'restoring' || undefined}
              onClick={restore}>
              {busy === 'restoring'
                ? t('rich-editor.history-restoring', 'Restoring…')
                : t('rich-editor.history-restore', 'Restore this version')}
            </button>
          )}
        </div>
      )}
    </SheetShell>
  );
}
