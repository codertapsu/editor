import { docToDisplayHtml, richContentTexts, textLanguage } from '@codertapsu/editor-render';
import type { JSONContent } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { type Editor, useEditorState } from '@tiptap/react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { AiRunError } from '../ai-run-error.js';
import { type AiPlace, applyAnswer, readAnswer } from '../editor/ai-apply.js';
import { aiInput, heldRange, isBlank, textOf } from '../editor/ai-input.js';
import { tableInTable } from '../editor/table-in-table.js';
import { useEditorHost } from '../editor-host.js';
import type { AiAction } from '../models/ai-action.model.js';
import type { AiErrorKind } from '../models/ai-error-kind.model.js';
import type { AiTarget } from '../models/ai-target.model.js';
import type { EditorAi } from '../models/editor-ai.model.js';
import type { EditorMarkdown } from '../models/editor-markdown.model.js';
import type { EditorNotice } from '../models/editor-notice.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { SheetShell } from './sheet-shell.js';

/**
 * AI help's own Vietnamese, which comes with this chunk: the code that loads
 * it (use-ai.tsx) adds it to the editor's words as it comes, before the sheet
 * draws. Exported, so that it goes by a value the app takes from the chunk,
 * which no build drops (addEditorWords says why).
 */
export { AI_VI } from '../i18n/ai-vi.js';

/** The longest input, where the host says none (EditorAi.maxInput). */
const MAX_INPUT = 8000;
/** Translate's languages, where the host says none (EditorAi.targets). */
const TARGETS: readonly string[] = ['vi', 'en'];
/** How many of the input's lines the sheet shows of what it would send. */
const SHOWN_LINES = 3;
/** How often a busy host's wait is worked out again, at most: what the sheet says of it changes by the minute. */
const MINUTE = 60_000;
/**
 * The longest wait the sheet keeps, in seconds: a month's. A longer one is
 * taken as a month, one past any calendar too, whose end would be no time
 * the sheet could write.
 */
const LONGEST_WAIT = 31 * 24 * 60 * 60;

/** The actions, in the order the sheet lists them, with their words. */
const ACTIONS: readonly { action: AiAction; key: string; label: string }[] = [
  { action: 'fix', key: 'rich-editor.ai-fix', label: 'Fix spelling and grammar' },
  { action: 'diacritics', key: 'rich-editor.ai-diacritics', label: 'Add Vietnamese accents' },
  { action: 'clearer', key: 'rich-editor.ai-clearer', label: 'Make it clearer' },
  { action: 'shorter', key: 'rich-editor.ai-shorter', label: 'Make it shorter' },
  { action: 'longer', key: 'rich-editor.ai-longer', label: 'Make it longer' },
  { action: 'formal', key: 'rich-editor.ai-formal', label: 'Make it more formal' },
  { action: 'friendly', key: 'rich-editor.ai-friendly', label: 'Make it friendlier' },
  { action: 'translate', key: 'rich-editor.ai-translate', label: 'Translate to…' },
  { action: 'summarise', key: 'rich-editor.ai-summarise', label: 'Summarise' },
  { action: 'actions', key: 'rich-editor.ai-actions', label: 'Find action items' },
  { action: 'continue', key: 'rich-editor.ai-continue', label: 'Continue writing' },
];

const KINDS: readonly AiErrorKind[] = ['busy', 'unavailable', 'off', 'failed'];

/** An action as it was asked: Translate's with its language. */
interface Ask {
  action: AiAction;
  target?: string;
}

/**
 * What the sheet shows: the actions, under what would be sent; Translate's
 * languages; the run under way; its answer, drawn; or why there is none,
 * with the wait a busy host asked for (`wait`, in seconds), which the sheet
 * keeps for as long as it lasts (Wait).
 */
type View =
  | { step: 'actions' }
  | { step: 'targets' }
  | { step: 'running'; ask: Ask }
  | { step: 'answer'; ask: Ask; answer: string; doc: JSONContent }
  | { step: 'error'; ask: Ask; kind: AiErrorKind; message: string; wait: number };

/**
 * A busy host's wait (AiRunError.retryAfterSec): when it ends, as a time
 * (Date.now()), so that a phone that stopped the sheet's timers in the
 * background still knows; how much of it was left when last worked out;
 * and the host's words for it, if any.
 */
interface Wait {
  until: number;
  left: number;
  message: string;
}

/** A wait of `seconds` from now. */
const waitOf = (seconds: number, message: string): Wait => ({
  until: Date.now() + seconds * 1000,
  left: seconds * 1000,
  message,
});

/**
 * When a long wait ends, in the person's language: its time of day, with
 * its day where that is not the day it was worked out on ("14:30", or
 * "Wednesday, 23 December 01:00", as `locale` writes them).
 */
function endOf({ until, left }: Wait, locale: string): { time: string; today: boolean } {
  const end = new Date(until);
  const today = new Date(until - left).toDateString() === end.toDateString();
  const time = new Intl.DateTimeFormat(
    locale,
    today
      ? { hour: 'numeric', minute: '2-digit' }
      : { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  ).format(end);

  return { time, today };
}

/** Whether a wait still holds, worked out from its end, which no stopped timer can put off. */
const holds = (wait: Wait | null): boolean => wait !== null && Date.now() < wait.until;

/**
 * Why a run failed, as an AiRunError says, by its kind: one of this copy of
 * the package (a host's subclass too, whatever its name), or anything with
 * its name and fields (one of another copy, which instanceof does not know).
 * Any other rejection, or an unknown kind, is `failed`: an AbortError too,
 * as the sheet lets go of a run as it aborts it, so one that comes here is
 * the host's own (its time limit's, say). Only busy's and off's message is
 * the host's text for the person; nothing else of an error is kept, so none
 * of it is ever shown.
 */
function failure(ask: Ask, error: unknown): Extract<View, { step: 'error' }> {
  const reason =
    error instanceof AiRunError ||
    (typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AiRunError')
      ? (error as { kind?: unknown; message?: unknown; retryAfterSec?: unknown })
      : null;
  const kind = KINDS.find((each) => each === reason?.kind) ?? 'failed';
  const message =
    (kind === 'busy' || kind === 'off') && typeof reason?.message === 'string' ? reason.message.trim() : '';
  const after = reason?.retryAfterSec;
  const wait = kind === 'busy' && typeof after === 'number' && after > 0 ? Math.min(after, LONGEST_WAIT) : 0;

  return { step: 'error', ask, kind, message, wait };
}

interface AiSheetProps {
  editor: Editor;
  /** What AI help works on, followed through every change since it opened. */
  target: AiTarget;
  /** The host's AI help (EditorHost.ai). */
  ai: EditorAi;
  /** The host's Markdown (EditorHost.markdown), loaded. */
  markdown: EditorMarkdown;
  /** The newest schema the editor may write now: the answer is read, and goes in, at it. */
  allowed: () => number;
  /** A coarse pointer: once the answer is in the keyboard stays down, so it shows whole. */
  touch: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** The notice under the editor: what went in says so there, and offers Undo. */
  notify: (notice: EditorNotice) => void;
  /**
   * The sheet is done: with the answer in, or with nothing; with the host's
   * AI help, if its last run said it is off (`off`), so that its entries go
   * as the sheet does, not while it says so.
   */
  onClose: (off: EditorAi | null) => void;
  translate: EditorTranslate;
}

/**
 * AI help's sheet (use-ai.tsx loads it, with the host's Markdown, the first
 * time AI help opens). First, what would be sent: the selection (two or
 * more of a table's cells, as a table of their own), or the whole text, its
 * first lines with words and its length against the host's limit, and that
 * nothing is sent until an action is chosen; then the actions. Nothing
 * blank is sent, nor anything longer than the limit, nor a part of it: the
 * actions are then off, and a line says why.
 *
 * An action sends the input (EditorAi.run), with Translate's language
 * picked first. While the answer is on its way the sheet says so, with
 * Cancel, which aborts the run as closing the sheet does; the sheet lets go
 * of it as it does, so its end says nothing. The answer shows read-only,
 * drawn as the read view draws it (as a version does in version history),
 * read as untrusted Markdown with only the input's chips (readAnswer). Then
 * it goes in place of the input (Replace), after it (Insert below), or on
 * from its end (Continue writing's Insert), as one undo step (applyAnswer),
 * or the same action and input are sent again (Retry). Replace is offered
 * only where the input's Markdown carries all its range holds
 * (AiInput.replaceable), never for several cells, and where it would put no
 * table in a table's cell (tableInTable), and works only while the range
 * holds what was sent; else a line says why. An editor that took no edits
 * by then takes nothing, and the notice says so.
 *
 * Why there is no answer: busy (the host's words, or the sheet's; with a
 * wait, Retry and the actions are off until it has passed, Back or not, and
 * a line of the sheet's own always says when that is), unavailable, off (no
 * Retry, which cannot help), or failed. A modal dialog (SheetShell); focus
 * goes into the view shown.
 */
export function AiSheet({
  editor,
  target,
  ai,
  markdown,
  allowed,
  touch,
  container,
  notify,
  onClose,
  translate: t,
}: AiSheetProps) {
  const host = useEditorHost();
  const locale = textLanguage(host.i18n?.locale());
  const ids = useId();
  const body = useRef<HTMLDivElement>(null);
  // The run under way: aborted by Cancel, by another run, and once the sheet goes.
  const running = useRef<AbortController | null>(null);
  // The host's AI help, if its last run said it is off (AiRunError's `off`): told as the sheet goes.
  const saidOff = useRef<EditorAi | null>(null);
  const [view, setView] = useState<View>({ step: 'actions' });
  // Taken once, as AI help opened: what the sheet shows is what is sent.
  const [input] = useState(() => aiInput(target, markdown, allowed()));
  const held = useEditorState({
    editor,
    selector: ({ editor: e }) => heldRange(e.state.doc, target.changes.moves, input) !== null,
  });

  const stop = () => {
    running.current?.abort();
    running.current = null;
  };
  useEffect(() => stop, []);

  // A busy host's wait, the sheet's while it is open, whichever view shows: Retry, the actions
  // and Translate's languages are off until it ends, as each tap would only be refused again.
  // What is left of it is worked out from its end: as it begins, as each view shows, as the page
  // shows again (a phone stops timers in the background), each minute, and at its end. Timed as
  // the error shows, in the same commit (a layout effect), so that nothing can pass between them.
  const [wait, setWait] = useState<Wait | null>(null);
  const waitUntil = wait?.until ?? 0;
  useLayoutEffect(() => {
    if (waitUntil === 0) {
      return undefined;
    }
    let timer = 0;
    const next = () => {
      window.clearTimeout(timer);
      const left = waitUntil - Date.now();
      setWait((now) => (now?.until !== waitUntil ? now : left > 0 ? { ...now, left } : null));
      if (left > 0) {
        timer = window.setTimeout(next, Math.min(left, MINUTE));
      }
    };
    const shown = () => {
      if (document.visibilityState === 'visible') {
        next();
      }
    };
    next();
    document.addEventListener('visibilitychange', shown);
    window.addEventListener('pageshow', shown);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', shown);
      window.removeEventListener('pageshow', shown);
    };
  }, [waitUntil, view.step]);

  // Focus into each view as it shows, read from its top.
  useLayoutEffect(() => {
    body.current?.focus({ preventScroll: true });
  }, [view.step]);

  // Replace would put the answer's table in the table's cell the input is in, which the editor never
  // makes (tableInTable): Insert below puts it after that table instead.
  const nested =
    view.step === 'answer' &&
    tableInTable(target.doc, input.from, Fragment.fromJSON(editor.schema, view.doc.content ?? []));
  const texts = useMemo(() => richContentTexts(t), [t]);
  const html = useMemo(
    () => (view.step === 'answer' ? docToDisplayHtml(view.doc, undefined, texts) : ''),
    [view, texts],
  );
  const languages = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([locale], { type: 'language' });
    } catch {
      names = null;
    }
    const name = (tag: string) => {
      try {
        return names?.of(tag) ?? tag;
      } catch {
        return tag;
      }
    };
    const tags = (Array.isArray(ai.targets) ? ai.targets : TARGETS).filter(
      (tag, index, all): tag is string => typeof tag === 'string' && tag.trim() !== '' && all.indexOf(tag) === index,
    );

    return tags.map((tag) => ({ tag, name: name(tag) }));
  }, [ai.targets, locale]);

  const max =
    typeof ai.maxInput === 'number' && Number.isFinite(ai.maxInput) && ai.maxInput > 0 ? ai.maxInput : MAX_INPUT;
  const count = (value: number) => value.toLocaleString(locale);
  const length = input.markdown.length;
  const refusal =
    isBlank(input.text) || isBlank(input.markdown)
      ? t('rich-editor.ai-blank', 'There is no text to send.')
      : length > max
        ? t(
            'rich-editor.ai-too-long',
            'This is {{ length }} characters long, and AI takes up to {{ max }}. Select a part of it, then try again.',
            { length: count(length), max: count(max) },
          )
        : null;
  // The input's first lines with words in them: no table's row without any (its line of dashes, or the
  // empty header Markdown gives a table without one), so that a column of cells shows each of them.
  const shownLines = input.markdown
    .split('\n')
    .filter((line) => !isBlank(line) && !/^\s*\|[\s|:-]*$/.test(line))
    .slice(0, SHOWN_LINES);
  const rows = ACTIONS.filter((row) => row.action !== 'translate' || languages.length > 0);
  const nameOf = (ask: Ask): string => {
    if (ask.action === 'translate' && ask.target !== undefined) {
      const language = languages.find((each) => each.tag === ask.target)?.name ?? ask.target;

      return `${t('rich-editor.ai-translate-to', 'Translate to')}: ${language}`;
    }
    const row = ACTIONS.find((each) => each.action === ask.action);

    return row ? t(row.key, row.label) : ask.action;
  };

  // The answer as a document, or null for an empty one, or one that will not read.
  const read = (answer: unknown): JSONContent | null => {
    if (typeof answer !== 'string') {
      return null;
    }
    try {
      const doc = readAnswer(answer, markdown, input, allowed());
      const node = editor.schema.nodeFromJSON(doc);

      return isBlank(textOf(node, 0, node.content.size)) ? null : doc;
    } catch {
      return null;
    }
  };

  // Sent only now, from the tap that chose the action; never while a busy host's wait holds.
  const send = (ask: Ask) => {
    if (refusal || holds(wait)) {
      return;
    }
    setWait(null);
    stop();
    const asking = ai;
    const control = new AbortController();
    running.current = control;
    setView({ step: 'running', ask });
    let asked: Promise<string>;
    try {
      asked = Promise.resolve(
        ai.run({
          action: ask.action,
          input: input.markdown,
          locale,
          ...(ask.target === undefined ? {} : { target: ask.target }),
          signal: control.signal,
        }),
      );
    } catch (error) {
      asked = Promise.reject(error);
    }
    asked.then(
      (answer) => {
        if (running.current === control) {
          running.current = null;
          saidOff.current = null;
          const doc = read(answer);
          setView(doc ? { step: 'answer', ask, answer, doc } : failure(ask, null));
        }
      },
      (error: unknown) => {
        // Cancel, Close and another run let go of a run as they abort it (stop), before its end can come
        // here: an AbortError that does is the host's own (its time limit's, say), and fails as any other.
        if (running.current === control) {
          running.current = null;
          const next = failure(ask, error);
          saidOff.current = next.kind === 'off' ? asking : null;
          if (next.wait > 0) {
            setWait(waitOf(next.wait, next.message));
          }
          setView(next);
        }
      },
    );
  };

  // Translate asks its language first, which only an input that may be sent, now, needs.
  const choose = (action: AiAction) => {
    if (action !== 'translate') {
      send({ action });
    } else if (!refusal && !holds(wait)) {
      setView({ step: 'targets' });
    }
  };

  // Done: whatever is on its way is called off, and with `refocus` the editor takes focus back.
  const leave = (refocus: boolean) => {
    stop();
    onClose(saidOff.current);
    if (refocus && !editor.isDestroyed) {
      editor.commands.focus();
    }
  };

  // The answer goes in, read again at the schema the editor may write now,
  // only while the editor takes edits. With a mouse the editor takes focus
  // back; by touch the keyboard stays down, so what went in shows whole,
  // with the notice's Undo by the thumb.
  const put = (place: AiPlace) => {
    if (view.step !== 'answer' || (place === 'replace' && !(held && input.replaceable))) {
      return;
    }
    let applied = false;
    if (editor.isEditable && !editor.isDestroyed) {
      try {
        const doc = readAnswer(view.answer, markdown, input, allowed());
        applied = applyAnswer(editor, place, Fragment.fromJSON(editor.schema, doc.content ?? []), input, target);
      } catch {
        applied = false;
      }
    }
    leave(!touch);
    notify(
      applied
        ? {
            text:
              place === 'replace'
                ? t('rich-editor.ai-replaced', 'Text replaced.')
                : t('rich-editor.ai-inserted', 'Text inserted.'),
            undo: true,
          }
        : { text: t('rich-editor.not-editable-now', "This can't be edited right now."), undo: false },
    );
  };

  // When a busy host's wait ends, which the sheet always says while Retry is off, whatever the
  // host's words: in a moment, in minutes, or at a time of day, as a spending cap can last hours.
  const waitText = (now: Wait): string => {
    if (now.left <= MINUTE) {
      return t('rich-editor.ai-wait-moment', 'You can try again in a moment.');
    }
    if (now.left < 60 * MINUTE) {
      return t('rich-editor.ai-wait-minutes', 'You can try again in {{ count }} minutes.', {
        count: Math.ceil(now.left / MINUTE),
      });
    }
    const { time, today } = endOf(now, locale);

    return today
      ? t('rich-editor.ai-wait-at', 'You can try again at {{ time }}.', { time })
      : t('rich-editor.ai-wait-on', 'You can try again on {{ time }}.', { time });
  };
  // Why a busy host turned the run down: its own words, or the sheet's.
  const busyText = (message: string, waits: boolean): string =>
    message ||
    (waits
      ? t('rich-editor.ai-busy-now', 'AI is busy right now.')
      : t('rich-editor.ai-busy', 'AI is busy right now. Try again later.'));
  const errorText = (error: Extract<View, { step: 'error' }>): string => {
    if (error.kind === 'busy') {
      return busyText(error.message, error.wait > 0);
    }
    if (error.message) {
      return error.message;
    }
    if (error.kind === 'unavailable') {
      return t('rich-editor.ai-unavailable', "AI isn't working right now. Try again.");
    }

    return error.kind === 'off'
      ? t('rich-editor.ai-off', "Writing with AI isn't available here.")
      : t('rich-editor.ai-failed', "AI couldn't answer this time. Try again.");
  };

  const retry = (ask: Ask, waiting: boolean) => (
    <button
      type="button"
      className="zre-ai__retry"
      aria-disabled={waiting || undefined}
      aria-describedby={waiting ? `${ids}-wait` : undefined}
      onClick={waiting ? undefined : () => send(ask)}>
      {t('rich-editor.retry', 'Retry')}
    </button>
  );

  // Why the actions are off: the input, or a busy host's wait, and when it ends.
  const off = refusal ?? (wait ? `${busyText(wait.message, true)} ${waitText(wait)}` : null);
  const actions = () => (
    <>
      <p className="zre-ai__meta">
        {target.whole
          ? t('rich-editor.ai-whole', 'The whole text: {{ length }} / {{ max }} characters', {
              length: count(length),
              max: count(max),
            })
          : t('rich-editor.ai-selection', 'The selection: {{ length }} / {{ max }} characters', {
              length: count(length),
              max: count(max),
            })}
      </p>
      {shownLines.length > 0 && (
        <blockquote className="zre-ai__input">
          {shownLines.map((line, index) => (
            <span key={index}>{line}</span>
          ))}
        </blockquote>
      )}
      <p id={`${ids}-why`} className={off ? 'zre-ai__note' : 'zre-ai__meta'}>
        {off ?? t('rich-editor.ai-hint', 'Nothing is sent until you choose an action.')}
      </p>
      {rows.map((row) => (
        <button
          key={row.action}
          type="button"
          className="zre-sheet__item"
          aria-disabled={off ? true : undefined}
          aria-describedby={off ? `${ids}-why` : undefined}
          onClick={() => choose(row.action)}>
          {t(row.key, row.label)}
        </button>
      ))}
    </>
  );

  const content = () => {
    switch (view.step) {
      case 'actions':
        return actions();
      case 'targets':
        return (
          <>
            <h3 className="zre-ai__heading">{t('rich-editor.ai-translate-to', 'Translate to')}</h3>
            {languages.map(({ tag, name }) => (
              <button
                key={tag}
                type="button"
                className="zre-sheet__item"
                onClick={() => send({ action: 'translate', target: tag })}>
                {name}
              </button>
            ))}
          </>
        );
      case 'running':
        return <h3 className="zre-ai__heading">{nameOf(view.ask)}</h3>;
      case 'answer':
        return (
          <>
            <h3 className="zre-ai__heading">{nameOf(view.ask)}</h3>
            {/* The renderer's markup alone goes in as HTML: docToDisplayHtml escapes every
                text and attribute it writes, and checks every address again, which is the
                only reason it may. The answer itself never goes in as HTML: readAnswer read
                it as Markdown, its HTML as text. */}
            <div
              className="zdoc-view zre-ai__preview"
              role="region"
              aria-label={t('rich-editor.ai-answer', 'The answer')}>
              <div className="zdoc" dangerouslySetInnerHTML={{ __html: html }} />
            </div>
            {view.ask.action !== 'continue' &&
              (input.cells ? (
                <p className="zre-ai__note">
                  {t(
                    'rich-editor.ai-cells',
                    "Several cells can't be replaced at once, so the answer can only go below the table.",
                  )}
                </p>
              ) : !input.replaceable ? (
                <p className="zre-ai__note">
                  {t(
                    'rich-editor.ai-would-lose',
                    "Replacing would lose formatting the answer can't carry, so it can only go below.",
                  )}
                </p>
              ) : nested ? (
                <p className="zre-ai__note">
                  {t(
                    'rich-editor.ai-table-in-table',
                    "A table can't go in a table's cell, so the answer can only go below the table.",
                  )}
                </p>
              ) : (
                !held && (
                  <p id={`${ids}-changed`} className="zre-ai__note">
                    {t('rich-editor.ai-changed', 'The text changed meanwhile, so the answer can only go below it.')}
                  </p>
                )
              ))}
          </>
        );
      case 'error':
        return (
          <>
            <h3 className="zre-ai__heading">{nameOf(view.ask)}</h3>
            <p className="zre-ai__note" role="alert">
              {errorText(view)}
            </p>
            {/* Out of the alert, which would say it again at each change. */}
            {wait && (
              <p id={`${ids}-wait`} className="zre-ai__meta">
                {waitText(wait)}
              </p>
            )}
          </>
        );
    }
  };

  const placeButton = (place: AiPlace, primary: boolean) => {
    const off = place === 'replace' && !held;

    return (
      <button
        key={place}
        type="button"
        className={primary ? 'zre-ai__apply' : 'zre-ai__retry'}
        aria-disabled={off || undefined}
        aria-describedby={off ? `${ids}-changed` : undefined}
        onClick={off ? undefined : () => put(place)}>
        {place === 'replace'
          ? t('rich-editor.ai-replace', 'Replace')
          : place === 'below'
            ? t('rich-editor.ai-insert-below', 'Insert below')
            : t('rich-editor.insert', 'Insert')}
      </button>
    );
  };

  const buttons = () => {
    if (view.step === 'running') {
      return (
        <button
          type="button"
          className="zre-ai__retry"
          onClick={() => {
            stop();
            setView({ step: 'actions' });
          }}>
          {t('rich-editor.ai-cancel', 'Cancel')}
        </button>
      );
    }
    if (view.step === 'answer') {
      // The first choice is the primary button, last in the row, as Restore is in version
      // history: Continue writing's answer goes at the input's end; action items go below
      // first; any other answer in place of the input, where Markdown carries what it holds
      // (never several cells) and no table would go in a table's cell, else below it alone.
      const places: AiPlace[] =
        view.ask.action === 'continue'
          ? ['continue']
          : !input.replaceable || nested
            ? ['below']
            : view.ask.action === 'actions'
              ? ['below', 'replace']
              : ['replace', 'below'];

      return (
        <>
          {retry(view.ask, false)}
          {places.map((place, index) => placeButton(place, index === 0)).reverse()}
        </>
      );
    }
    if (view.step === 'error' && view.kind !== 'off') {
      return retry(view.ask, wait !== null);
    }

    return null;
  };
  const shown = buttons();

  return (
    <SheetShell
      title={t('rich-editor.ai', 'Write with AI')}
      container={container}
      onBack={view.step === 'actions' || view.step === 'running' ? undefined : () => setView({ step: 'actions' })}
      onClose={() => leave(true)}
      translate={t}>
      <div ref={body} className="zre-ai__body" tabIndex={-1} aria-busy={view.step === 'running' || undefined}>
        {content()}
      </div>
      {/* Always in the page, so a screen reader hears it as the run starts. */}
      <p className="zre-ai__status" role="status">
        {view.step === 'running' ? t('rich-editor.ai-running', 'Writing…') : ''}
      </p>
      {shown && <div className="zre-ai__actions">{shown}</div>}
    </SheetShell>
  );
}
