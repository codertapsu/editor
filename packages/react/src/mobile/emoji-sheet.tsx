import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { createEmojiPicker } from '../editor/emoji-data.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { swallowEscapeKeyup } from './insert-sheet.js';
import { followVisibleViewport } from './keyboard.js';
import { useFollower } from './use-follower.js';

interface EmojiSheetProps {
  open: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Touch: focus starts on Close, keeping the keyboard down; with a keyboard, in the search. */
  coarse: boolean;
  /** Runs inside the tap on an emoji (the emoji and its id), so the editor takes focus back there. */
  onPick: (emoji: string, id: string) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/** The light or dark base on screen now: the picker is built for one. */
const appTheme = (): 'light' | 'dark' =>
  document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

/** The search field inside the picker's shadow root (the picker is the host's one child), once drawn. */
const searchIn = (host: HTMLElement | null): HTMLElement | null =>
  host?.firstElementChild?.shadowRoot?.querySelector<HTMLElement>('input') ?? null;

/**
 * The emoji sheet: emoji-mart's picker, with its search, its categories and
 * its "Frequently used" first; a pick here ranks up in the ":" list too. It
 * downloads with the first opening; meanwhile the sheet says so, and says so
 * again if the download fails.
 *
 * A modal dialog, as the other sheets are: Escape, Close and a tap outside
 * close it. emoji-mart keeps the keys pressed in it to itself, so Escape is
 * heard on the way in (an Escape that clears a search is the search's), and
 * Tab wraps through a guard at each end rather than on the keys. On a phone
 * it opens where the keyboard was; a pick gives the editor focus back in the
 * same tap, so the keyboard returns. Its search keeps the keyboard up once
 * tapped, so the sheet rides on it.
 */
export function EmojiSheet({ open, container, coarse, onPick, onClose, translate: t }: EmojiSheetProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const dialog = useRef<HTMLDivElement | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  // Read when emoji-mart calls back: the latest, not those of the opening.
  const latest = useRef({ onPick, onClose, t });
  latest.current = { onPick, onClose, t };
  // It rides on the keyboard, and is found for Escape.
  const follower = useFollower(followVisibleViewport);
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      dialog.current = element;
      follower(element);
    },
    [follower],
  );

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const target = host.current;
    let picker: HTMLElement | null = null;
    let cancelled = false;
    setStatus('loading');
    // Focus goes in at once; with a keyboard, emoji-mart's search takes it once drawn.
    close.current?.focus({ preventScroll: true });
    createEmojiPicker({
      theme: appTheme(),
      coarse,
      translate: latest.current.t,
      onSelect: (emoji, id) => latest.current.onPick(emoji, id),
    }).then(
      (element) => {
        if (cancelled || !target) {
          return;
        }
        picker = element;
        target.append(element);
        setStatus('ready');
      },
      () => {
        if (!cancelled) {
          setStatus('failed');
        }
      },
    );

    return () => {
      cancelled = true;
      picker?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built on each opening, for the theme and language of the moment
  }, [open]);

  // Escape on the way in, before emoji-mart's search stops it.
  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      const field = event.composedPath()[0];
      if (field instanceof HTMLInputElement && field.value) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      swallowEscapeKeyup();
      latest.current.onClose();
    };
    element.addEventListener('keydown', onKeyDown, true);

    return () => element.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  if (!open) {
    return null;
  }

  const title = t('rich-editor.emoji', 'Emoji');

  return createPortal(
    <div ref={attach} className="zre-sheet zre-sheet--keyboard" role="dialog" aria-modal="true" aria-label={title}>
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={onClose} />
      <div className="zre-sheet__panel zre-emoji-sheet">
        {/* Shift+Tab from Close goes round to the search. */}
        <span className="zre-emoji-sheet__guard" tabIndex={0} onFocus={() => searchIn(host.current)?.focus()} />
        <div className="zre-sheet__header">
          <strong className="zre-sheet__title">{title}</strong>
          <button ref={close} type="button" className="zre-sheet__close" onClick={onClose}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        <div ref={host} className="zre-emoji-sheet__picker" />
        {/* Always in the sheet, so a screen reader hears it change. */}
        <p className="zre-emoji-sheet__status" role="status">
          {status === 'loading'
            ? t('rich-editor.emoji-loading', 'Loading emoji…')
            : status === 'failed'
              ? t('rich-editor.emoji-unavailable', "Couldn't load emoji. Check your connection and try again.")
              : null}
        </p>
        {/* Tab past the picker's last field comes back to Close. */}
        <span className="zre-emoji-sheet__guard" tabIndex={0} onFocus={() => close.current?.focus()} />
      </div>
    </div>,
    container,
  );
}
