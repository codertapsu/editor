import { textLanguage } from '@codertapsu/editor-render';
import { type Editor, isMacOS } from '@tiptap/core';
import {
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';

import { createFindSession, FIND_DELAY_MS, type FindBand, type FindResult } from './editor/find-session.js';
import { useEditorHost } from './editor-host.js';
import { DockButton, Icon, keepFocus } from './mobile/dock-button.js';
import { swallowEscapeKeyup } from './mobile/insert-sheet.js';
import { followKeyboard } from './mobile/keyboard.js';
import { DOCK_HEIGHT, type DockPlacement } from './mobile/keyboard-dock.js';
import { useFollower } from './mobile/use-follower.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type ReplaceCode = typeof import('./find-replace-row.js');

/**
 * The replace row (find-replace-row.tsx): a chunk of its own, loaded the
 * first time Replace is pressed, as most finding replaces nothing. One
 * promise for every bar on the page, forgotten if it fails, so the next
 * press asks for it again. Named for webpack, as the other tools' chunks are.
 */
let replaceCode: Promise<ReplaceCode> | null = null;
let replaceLoaded: ReplaceCode | null = null;
function loadReplace(): Promise<ReplaceCode> {
  replaceCode ??= import(/* webpackChunkName: "editor-find-replace" */ './find-replace-row.js').then(
    (module) => (replaceLoaded = module),
    (error: unknown) => {
      replaceCode = null;
      throw error;
    },
  );

  return replaceCode;
}

/** Whether a key press is a keyboard still composing a word, which takes Enter and Escape as its own. */
const composing = (event: ReactKeyboardEvent): boolean => event.nativeEvent.isComposing || event.keyCode === 229;

/** Mod-F: Ctrl+F, or ⌘F on a Mac. */
const isFindKey = (event: ReactKeyboardEvent): boolean =>
  event.key.toLowerCase() === 'f' && (isMacOS() ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey;

/** How long typing pauses before a screen reader is told the count, which it would hear again for each letter. */
const SAY_DELAY_MS = 500;

interface FindBarProps {
  editor: Editor;
  /** Counts each time the bar is asked for (Mod-F, Find): its field takes focus again, with the selection's text. */
  asked: number;
  /** The dock's place, which the bar takes: above the text, or on the keyboard. */
  placement: DockPlacement;
  /** The editor takes edits: Replace is offered. */
  editable: boolean;
  /** The editor's notice: what Replace all did, with Undo, or that the replace row could not load. */
  notify: (notice: EditorNotice) => void;
  /** How much of the bottom of the screen the bar covers on the keyboard; none above the text. */
  onCover: (height: number) => void;
  /** Escape or Close: the editor has focus back, at the current match. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * The find bar, in the dock's place while it is open: above the text with a
 * mouse, on the keyboard on a phone. Its field finds what is typed in it, in
 * every text block of the note (createFindSession), once typing pauses, also
 * while a keyboard is still composing the word, and at once as it is done:
 * "3/12" says which match is current, "No results" that there is none. A
 * screen reader is told "3 of 12" once typing pauses, and at once after Next
 * or Previous. Enter goes to the next match and Shift+Enter to the one
 * before, as the arrows do, but never while a keyboard composes a word;
 * pressed before typing pauses, Enter goes to the first match of what is
 * typed. Mod-F again, anywhere in the bar, selects the field's text. "Aa"
 * makes case count and "Áá" accents, both off at first, so that "viet" finds
 * "Việt" and "VIỆT". Replace, while the editor takes edits, shows the replace
 * row (find-replace-row.tsx); if its code cannot load, the editor's notice
 * says so.
 *
 * Escape or Close closes it: its highlights go, and the editor takes focus
 * back at the current match, inside the press, so a phone's keyboard comes
 * back with it. The bar's buttons never take focus from its field, which
 * takes it back as the replace row goes.
 */
export function FindBar({ editor, asked, placement, editable, notify, onCover, onClose, translate: t }: FindBarProps) {
  const onKeyboard = placement === 'keyboard';
  const root = useRef<HTMLDivElement | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const keyboard = useRef(onKeyboard);
  keyboard.current = onKeyboard;
  // What can be seen of the text: under the bar above it, or over the bar on the keyboard.
  const [session] = useState(() =>
    createFindSession(editor, (): FindBand => {
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const box = root.current?.getBoundingClientRect();
      if (!box || box.height === 0) {
        return { top, bottom };
      }

      return keyboard.current ? { top, bottom: Math.min(bottom, box.top) } : { top: Math.max(top, box.bottom), bottom };
    }),
  );
  const result = useSyncExternalStore(session.subscribe, session.get);
  const [text, setText] = useState('');
  // What is looked for: the field's text once typing pauses, a word still composed or not.
  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [matchAccents, setMatchAccents] = useState(false);
  const [replacing, setReplacing] = useState(false);
  // The replace row's code came in: drawn again, with it.
  const [, arrived] = useState(0);
  // What a screen reader is told, in a live region of its own: the count in words.
  const [said, setSaid] = useState('');
  const typing = useRef(0);
  const latest = useRef({ notify, t });
  latest.current = { notify, t };
  const language = textLanguage(useEditorHost().i18n?.locale());
  const replaceId = useId();

  useEffect(() => {
    session.search({ text: query, matchCase, matchAccents });
  }, [session, query, matchCase, matchAccents]);

  // Each letter typed waits for the next: a long note is searched once a word, not once a letter.
  const searchSoon = (value: string) => {
    window.clearTimeout(typing.current);
    typing.current = window.setTimeout(() => setQuery(value), FIND_DELAY_MS);
  };
  const searchNow = useCallback((value: string) => {
    window.clearTimeout(typing.current);
    typing.current = 0;
    setQuery(value);
  }, []);
  useEffect(() => () => window.clearTimeout(typing.current), []);

  // Asked for: from the caret, with the selection's text if it is some, and
  // the field's text selected to type over. Inside the press that asked, so
  // a phone's keyboard comes up for it.
  useLayoutEffect(() => {
    const seed = session.restart();
    const input = field.current;
    if (seed !== null) {
      setText(seed);
      searchNow(seed);
      if (input) {
        input.value = seed;
      }
    }
    input?.focus({ preventScroll: true });
    input?.select();
  }, [session, asked, searchNow]);

  const rows = onKeyboard ? (replacing && editable ? 3 : 2) : 0;
  useEffect(() => {
    onCover(rows * DOCK_HEIGHT);
  }, [rows, onCover]);

  useEffect(() => {
    if (!replacing || replaceLoaded) {
      return undefined;
    }
    let live = true;
    loadReplace().then(
      () => live && arrived((count) => count + 1),
      // Not loaded (offline, say): said, and the toggle is off again, for the next press to ask again.
      () => {
        if (live) {
          setReplacing(false);
          latest.current.notify({
            text: latest.current.t(
              'rich-editor.find-replace-unavailable',
              "Couldn't load Replace. Check your connection and try again.",
            ),
            undo: false,
          });
        }
      },
    );

    return () => {
      live = false;
    };
  }, [replacing]);

  // The replace row came, and the bar grew over the text (on the keyboard)
  // or pushed it down (above it): the current match is shown clear of it
  // again. It went (Replace pressed again, or the editor stopped taking
  // edits): if its field had focus, which falls to the page with it, where
  // Escape and Enter do nothing and a phone's keyboard goes, the find field
  // takes it.
  const replaceShown = replacing && editable && replaceLoaded !== null;
  const rowShown = useRef(false);
  useLayoutEffect(() => {
    if (replaceShown) {
      session.show();
    } else if (rowShown.current && (document.activeElement === null || document.activeElement === document.body)) {
      field.current?.focus({ preventScroll: true });
    }
    rowShown.current = replaceShown;
  }, [session, replaceShown]);

  const follower = useFollower(onKeyboard ? followKeyboard : null);
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      root.current = element;
      follower(element);
    },
    [follower],
  );

  const close = () => {
    session.finish();
    editor.commands.focus();
    onClose();
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (isFindKey(event)) {
      // Mod-F again, wherever the bar has focus: the field's text, to type over, and never the browser's find.
      event.preventDefault();
      field.current?.focus({ preventScroll: true });
      field.current?.select();

      return;
    }
    if (event.key !== 'Escape' || composing(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    swallowEscapeKeyup();
    close();
  };

  const number = new Intl.NumberFormat(language);
  const wordsOf = (shown: FindResult) =>
    shown.current !== -1
      ? t('rich-editor.find-count', '{{ current }} of {{ count }}', {
          current: number.format(shown.current + 1),
          count: number.format(shown.count),
        })
      : shown.text !== ''
        ? t('rich-editor.find-none', 'No results')
        : '';
  const words = wordsOf(result);
  useEffect(() => {
    const timer = window.setTimeout(() => setSaid(words), SAY_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [words]);

  // Next or Previous: said at once, as the person asked for it.
  const move = (back: boolean) => {
    if (back) {
      session.previous();
    } else {
      session.next();
    }
    setSaid(wordsOf(session.get()));
  };

  const onFieldKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !composing(event)) {
      event.preventDefault();
      // What is typed is looked for first, if typing has not paused yet, and
      // not shown yet: Enter goes to the first match it finds, not past it,
      // and Shift+Enter to the one before.
      const { value } = event.currentTarget;
      session.search({ text: value, matchCase, matchAccents }, false);
      searchNow(value);
      move(event.shiftKey);
    }
  };

  // Looked for once typing pauses, also while a keyboard composes a word:
  // on Android a keyboard keeps one composed until a space or the search
  // key, so waiting for its end would find nothing as the person types.
  // Finding only draws highlights in the note, which leaves the word being
  // composed here alone. Enter and Escape, which act, wait for its end.
  const onFieldChange = (event: ChangeEvent<HTMLInputElement>) => {
    setText(event.target.value);
    searchSoon(event.target.value);
  };

  const count =
    result.current !== -1
      ? `${number.format(result.current + 1)}/${number.format(result.count)}`
      : result.text !== ''
        ? t('rich-editor.find-none', 'No results')
        : '';
  const fieldLabel = t('rich-editor.find-field', 'Find in note');
  const ReplaceRow = replaceLoaded?.ReplaceRow;

  // "3/12", or "No results": beside the field with a mouse. On the keyboard,
  // in the second row's free space, between "Áá" and Replace: beside the
  // field on a narrow phone it took the field's width, and "Không có kết
  // quả" left 55px of 360 for what was typed.
  const counted = (
    <span className="zre-find__count" aria-hidden="true">
      {count}
    </span>
  );
  const search = (
    <div className="zre-find__field">
      <input
        ref={field}
        className="zre-find__input"
        type="text"
        value={text}
        aria-label={fieldLabel}
        placeholder={fieldLabel}
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={onFieldChange}
        // A word done: looked for at once, as Enter would.
        onCompositionEnd={(event) => searchNow(event.currentTarget.value)}
        onKeyDown={onFieldKeyDown}
      />
      {!onKeyboard && counted}
      <span className="zre-visually-hidden" role="status">
        {said}
      </span>
    </div>
  );
  const moves = (
    <>
      <DockButton
        label={t('rich-editor.find-previous', 'Previous match')}
        disabled={result.count === 0}
        onPress={() => move(true)}>
        <Icon name="arrow_upward" />
      </DockButton>
      <DockButton
        label={t('rich-editor.find-next', 'Next match')}
        disabled={result.count === 0}
        onPress={() => move(false)}>
        <Icon name="arrow_downward" />
      </DockButton>
    </>
  );
  const options = (
    <>
      <DockButton
        label={t('rich-editor.find-match-case', 'Match case')}
        pressed={matchCase}
        onPress={() => setMatchCase((on) => !on)}>
        <span className="zre-find__glyph" aria-hidden="true">
          Aa
        </span>
      </DockButton>
      <DockButton
        label={t('rich-editor.find-match-accents', 'Match accents')}
        pressed={matchAccents}
        onPress={() => setMatchAccents((on) => !on)}>
        <span className="zre-find__glyph" aria-hidden="true">
          Áá
        </span>
      </DockButton>
    </>
  );
  const replaceToggle = editable && (
    <button
      type="button"
      className="zre-dock__button zre-dock__button--text zre-find__toggle"
      aria-expanded={replacing}
      aria-controls={replacing && ReplaceRow ? replaceId : undefined}
      {...keepFocus}
      onClick={() => setReplacing((on) => !on)}>
      <span className="zre-dock__text">{t('rich-editor.find-replace', 'Replace')}</span>
    </button>
  );
  const closeButton = (
    <DockButton label={t('rich-editor.close', 'Close')} text={t('rich-editor.close', 'Close')} onPress={close} />
  );

  const bar = (
    <div
      ref={attach}
      role="search"
      aria-label={t('rich-editor.find', 'Find')}
      className={`zre-find zre-find--${placement}`}
      onKeyDown={onKeyDown}>
      {onKeyboard ? (
        <>
          <div className="zre-find__row">
            {search}
            {moves}
            {closeButton}
          </div>
          <div className="zre-find__row">
            {options}
            <span className="zre-find__gap">{counted}</span>
            {replaceToggle}
          </div>
        </>
      ) : (
        <div className="zre-find__row">
          {search}
          {moves}
          {options}
          {replaceToggle}
          {closeButton}
        </div>
      )}
      {replacing && editable && ReplaceRow && (
        <ReplaceRow
          id={replaceId}
          editor={editor}
          session={session}
          count={result.replaceable}
          notify={notify}
          language={language}
          translate={t}
        />
      )}
    </div>
  );

  // Fixed to the keyboard: portaled, so no transformed ancestor breaks `position: fixed`.
  return onKeyboard ? createPortal(bar, document.body) : bar;
}
