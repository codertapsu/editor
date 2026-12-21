import { textLanguage } from '@codertapsu/editor-render';
import { type Editor, isMacOS } from '@tiptap/core';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';

import { createFindSession, type FindBand } from './editor/find-session.js';
import { useEditorHost } from './editor-host.js';
import { DockButton, Icon } from './mobile/dock-button.js';
import { swallowEscapeKeyup } from './mobile/insert-sheet.js';
import { followKeyboard } from './mobile/keyboard.js';
import { DOCK_HEIGHT, type DockPlacement } from './mobile/keyboard-dock.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

/** Whether a key press is a keyboard still composing a word, which takes Enter and Escape as its own. */
const composing = (event: ReactKeyboardEvent): boolean => event.nativeEvent.isComposing || event.keyCode === 229;

interface FindBarProps {
  editor: Editor;
  /** Counts each time the bar is asked for (Mod-F, Find): its field takes focus again, with the selection's text. */
  asked: number;
  /** The dock's place, which the bar takes: above the text, or on the keyboard. */
  placement: DockPlacement;
  /** How much of the bottom of the screen the bar covers on the keyboard; none above the text. */
  onCover: (height: number) => void;
  /** Escape or Close: the editor has focus back, at the current match. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * The find bar, in the dock's place while it is open: above the text with a
 * mouse, on the keyboard on a phone. Its field finds as it is typed in, in
 * every text block of the note (createFindSession): "3/12" says which match
 * is current, "No results" that there is none. Enter goes to the next match
 * and Shift+Enter to the one before, as the arrows do; Mod-F again selects
 * the field's text. "Aa" makes case count and "Áá" accents, both off at
 * first, so that "viet" finds "Việt" and "VIỆT".
 *
 * Escape or Close closes it: its highlights go, and the editor takes focus
 * back at the current match, inside the press, so a phone's keyboard comes
 * back with it. The bar's buttons never take focus from its field.
 */
export function FindBar({ editor, asked, placement, onCover, onClose, translate: t }: FindBarProps) {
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
  const [matchCase, setMatchCase] = useState(false);
  const [matchAccents, setMatchAccents] = useState(false);
  const language = textLanguage(useEditorHost().i18n?.locale());

  useEffect(() => {
    session.search({ text, matchCase, matchAccents });
  }, [session, text, matchCase, matchAccents]);

  // Asked for: from the caret, with the selection's text if it is some, and
  // the field's text selected to type over. Inside the press that asked, so
  // a phone's keyboard comes up for it.
  useLayoutEffect(() => {
    const seed = session.restart();
    const input = field.current;
    if (seed !== null) {
      setText(seed);
      if (input) {
        input.value = seed;
      }
    }
    input?.focus({ preventScroll: true });
    input?.select();
  }, [session, asked]);

  const rows = onKeyboard ? 2 : 0;
  useEffect(() => {
    onCover(rows * DOCK_HEIGHT);
  }, [rows, onCover]);

  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      root.current = element;

      return onKeyboard ? followKeyboard(element) : undefined;
    },
    [onKeyboard],
  );

  const close = () => {
    session.finish();
    editor.commands.focus();
    onClose();
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Escape' || composing(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    swallowEscapeKeyup();
    close();
  };

  const onFieldKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !composing(event)) {
      event.preventDefault();
      if (event.shiftKey) {
        session.previous();
      } else {
        session.next();
      }
    } else if (
      event.key.toLowerCase() === 'f' &&
      (isMacOS() ? event.metaKey : event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey
    ) {
      // Mod-F again: the field's text, to type over, and never the browser's find.
      event.preventDefault();
      event.currentTarget.select();
    }
  };

  const number = new Intl.NumberFormat(language);
  const count =
    result.current !== -1
      ? `${number.format(result.current + 1)}/${number.format(result.count)}`
      : text !== ''
        ? t('rich-editor.find-none', 'No results')
        : '';
  const fieldLabel = t('rich-editor.find-field', 'Find in note');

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
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onFieldKeyDown}
      />
      <span className="zre-find__count" role="status">
        {count}
      </span>
    </div>
  );
  const moves = (
    <>
      <DockButton
        label={t('rich-editor.find-previous', 'Previous match')}
        disabled={result.count === 0}
        onPress={session.previous}>
        <Icon name="arrow_upward" />
      </DockButton>
      <DockButton label={t('rich-editor.find-next', 'Next match')} disabled={result.count === 0} onPress={session.next}>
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
            <span className="zre-find__gap" />
          </div>
        </>
      ) : (
        <div className="zre-find__row">
          {search}
          {moves}
          {options}
          {closeButton}
        </div>
      )}
    </div>
  );

  // Fixed to the keyboard: portaled, so no transformed ancestor breaks `position: fixed`.
  return onKeyboard ? createPortal(bar, document.body) : bar;
}
