import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { parseEmbedUrl } from '@codertapsu/editor-core';

import { normalizeHref } from '../editor/link.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { swallowEscapeKeyup, wrapTab } from './insert-sheet.js';
import { followVisibleViewport } from './keyboard.js';
import { useFollower } from './use-follower.js';

/**
 * Whether a key press belongs to a composition (a keyboard's word in
 * progress). Safari can send the Enter that commits one with `isComposing`
 * already false; it still reads as key code 229 then.
 */
export const composing = (event: ReactKeyboardEvent): boolean =>
  event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;

/** What the link sheet opens on: the link being edited, and whether it asks for the text to show. */
export interface LinkSheetRequest {
  href: string;
  /** An existing link: the sheet offers to remove it. */
  editing: boolean;
  /** Nothing selected: the link goes in at the caret, so it asks for its text. */
  withText: boolean;
  /** A link to embed (the "+" sheet's video or embed): a player, or else a link. */
  embed?: boolean;
}

interface LinkSheetProps {
  request: LinkSheetRequest | null;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Runs inside the tap, so the editor takes focus back there: on iOS, the keyboard returns. */
  onApply: (href: string, text: string) => void;
  /** An embed's link as typed: one a provider plays (parseEmbedUrl), or a web link. Inside the tap, as onApply. */
  onEmbed: (value: string) => void;
  onRemove: () => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/** One opening of the sheet: the panel for one request. */
type LinkPanelProps = Omit<LinkSheetProps, 'request'> & { request: LinkSheetRequest };

// A key per opening: every request is a new object, and its panel a new one.
const openingKeys = new WeakMap<LinkSheetRequest, number>();
let openings = 0;

function openingKey(request: LinkSheetRequest): number {
  let key = openingKeys.get(request);
  if (key === undefined) {
    openings += 1;
    key = openings;
    openingKeys.set(request, key);
  }

  return key;
}

/**
 * Entering a link. Native fields, so composing keyboards and the OS's own
 * suggestions work as anywhere else, and a URL keyboard. `https://` is added
 * when the scheme is missing; anything but a web, mail or phone link is
 * refused, with the reason said beside the field. A modal dialog: focus
 * starts in the address and stays inside (Tab wraps), Escape closes, and
 * every way out gives focus back to the editor in the same tap.
 *
 * Unlike the "+" sheet, it keeps the keyboard up, so it rides on it: its
 * panel is placed in what the keyboard leaves visible, followed in the
 * viewport event as the dock is, inside a dialog as well as on the page.
 */
export function LinkSheet(props: LinkSheetProps) {
  const { request } = props;
  if (!request) {
    return null;
  }

  // Each opening is a panel of its own, its fields drawn with the link it is
  // about. Filled from an effect, they showed empty first, for as long as the
  // effect took to run.
  return <LinkPanel key={openingKey(request)} {...props} request={request} />;
}

function LinkPanel({ request, container, onApply, onEmbed, onRemove, onClose, translate: t }: LinkPanelProps) {
  const [href, setHref] = useState(() => request.href);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const address = useRef<HTMLInputElement>(null);
  const textField = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const follower = useFollower(followVisibleViewport);
  const ids = useId();

  // Focus starts in the address, once the panel is there.
  useEffect(() => {
    address.current?.focus({ preventScroll: true });
  }, []);

  const apply = (event: FormEvent) => {
    event.preventDefault();
    if (request.embed) {
      // A provider's link plays; any other web, mail or phone link goes in as a link.
      if (!parseEmbedUrl(href) && !normalizeHref(href)) {
        setInvalid(true);
        address.current?.focus();

        return;
      }
      onEmbed(href.trim());

      return;
    }
    const normalized = normalizeHref(href);
    if (!normalized) {
      setInvalid(true);
      address.current?.focus();

      return;
    }
    // With no text given, the link shows the address as it was typed: an email
    // address, not its mailto: link.
    onApply(normalized, text.trim() || href.trim());
  };

  // Return on a phone's keyboard sends Enter whatever its key says ("next"),
  // which would apply the link before its text is filled in: with the text to
  // come, Enter checks the address and moves on to the text instead. Not while
  // a keyboard is composing: there, Enter commits the word.
  const onAddressKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Enter' || composing(event) || !request.withText) {
      return;
    }
    event.preventDefault();
    if (!normalizeHref(href)) {
      setInvalid(true);

      return;
    }
    textField.current?.focus();
  };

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

  const title = request.embed
    ? t('rich-editor.embed-title', 'Embed from a link')
    : request.editing
      ? t('rich-editor.link-edit', 'Edit link')
      : t('rich-editor.link-add', 'Add link');

  return createPortal(
    <div
      ref={follower}
      className="zre-sheet zre-sheet--keyboard"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={onKeyDown}>
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={onClose} />
      <div ref={panel} className="zre-sheet__panel">
        <div className="zre-sheet__header">
          <strong className="zre-sheet__title">{title}</strong>
          <button type="button" className="zre-sheet__close" onClick={onClose}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        <form className="zre-link-sheet" noValidate onSubmit={apply}>
          <label className="zre-link-sheet__field" htmlFor={`${ids}-href`}>
            {request.embed
              ? t('rich-editor.embed-url', 'Link to a video or a page')
              : t('rich-editor.link-url', 'Address')}
          </label>
          <input
            ref={address}
            id={`${ids}-href`}
            className="zre-link-sheet__input"
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint={request.withText ? 'next' : 'done'}
            placeholder="https://"
            value={href}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${ids}-error` : undefined}
            onKeyDown={onAddressKeyDown}
            onChange={(event) => {
              setHref(event.target.value);
              setInvalid(false);
            }}
          />
          {invalid && (
            <p id={`${ids}-error`} className="zre-link-sheet__error" role="alert">
              {request.embed
                ? t('rich-editor.embed-invalid', 'Enter a web link.')
                : t('rich-editor.link-invalid', 'Enter a web, email or phone link.')}
            </p>
          )}
          {request.withText && (
            <>
              <label className="zre-link-sheet__field" htmlFor={`${ids}-text`}>
                {t('rich-editor.link-text', 'Text to show')}
              </label>
              <input
                ref={textField}
                id={`${ids}-text`}
                className="zre-link-sheet__input"
                type="text"
                enterKeyHint="done"
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </>
          )}
          <div className="zre-link-sheet__actions">
            {request.editing && (
              <button type="button" className="zre-link-sheet__remove" onClick={onRemove}>
                {t('rich-editor.link-remove', 'Remove link')}
              </button>
            )}
            <button type="submit" className="zre-link-sheet__apply">
              {request.embed ? t('rich-editor.embed-insert', 'Insert') : t('rich-editor.link-apply', 'Apply')}
            </button>
          </div>
        </form>
      </div>
    </div>,
    container,
  );
}
