import { dateChipLabel, formatDateLabel, isIsoDate } from '@codertapsu/editor-core';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';

import { dayOf } from '../editor/chip-days.js';
import { quickDays } from '../editor/quick-days.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { SheetShell } from './sheet-shell.js';

interface DateSheetProps {
  /** The day the field starts on, `YYYY-MM-DD`: the chip's, or '' for today. */
  day: string;
  /** The button beside the field: "Insert", or "Change" for a chip's day. */
  action: string;
  /** The editor's language: each day is written out in it. */
  locale: string;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Runs inside the tap, so the editor takes focus back there: on iOS, the keyboard returns. */
  onChoose: (iso: string) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * A day for a date chip: today, tomorrow or next week at once, each with its
 * day written out, or any other in the browser's own date field, which the
 * person opens. The editor never does: iOS has no showPicker() for a date
 * (webkit.org/b/261703), and Android passes over a field it has not laid out
 * yet. Either does nothing then, and throws nothing.
 *
 * The field starts on a day, as an iPhone draws an empty one as a blank box.
 * Its day goes in with the button beside it, or Enter, which read the field
 * then. No event of the field's puts it in: an iPhone's calendar reports a
 * change with each day touched, and with today as it opens on an empty
 * field. Emptied, as Android's calendar can, it puts nothing in, and takes
 * the focus.
 *
 * A modal dialog on SheetShell, opened with a phone's keyboard down, as the
 * "+" sheet is. Focus starts on the first day, not in the field, whose
 * calendar an iPhone opens with the focus. A press outside while the field is
 * in use only leaves the field: an iPhone hands the page the press that closes
 * the calendar.
 */
export function DateSheet({ day, action, locale, container, onChoose, onClose, translate: t }: DateSheetProps) {
  // As the sheet opened: its days are written out, and stay those past midnight.
  const [now] = useState(() => new Date());
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const fieldInUse = useRef(false);
  const ids = useId();

  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('.zre-sheet__item')?.focus({ preventScroll: true });
    // As each press begins: by its click, the field has lost the focus.
    const pressed = () => {
      fieldInUse.current = document.activeElement === field.current;
    };
    document.addEventListener('pointerdown', pressed, true);

    return () => document.removeEventListener('pointerdown', pressed, true);
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const chosen = field.current?.value;
    if (isIsoDate(chosen)) {
      onChoose(chosen);
    } else {
      field.current?.focus();
    }
  };

  return (
    <SheetShell
      title={t('rich-editor.insert-date', 'Date')}
      container={container}
      panelRef={panel}
      onClose={onClose}
      onPressOutside={() => {
        if (!fieldInUse.current) {
          onClose();
        }
      }}
      translate={t}>
      <ul className="zre-sheet__list">
        {quickDays(now).map(({ name, iso }) => (
          <li key={name}>
            <button type="button" className="zre-sheet__item" data-day={iso} onClick={() => onChoose(iso)}>
              <span>
                {name === 'next-week'
                  ? t('rich-editor.date-next-week', 'Next week')
                  : formatDateLabel(iso, { locale, now })}
              </span>
              <small>{dateChipLabel(iso, { locale })}</small>
            </button>
          </li>
        ))}
      </ul>
      <form className="zre-link-sheet" noValidate onSubmit={submit}>
        <label className="zre-link-sheet__field" htmlFor={`${ids}-day`}>
          {t('rich-editor.date-other', 'Another day')}
        </label>
        <div className="zre-date-sheet__row">
          <input
            ref={field}
            id={`${ids}-day`}
            className="zre-link-sheet__input zre-date-sheet__input"
            type="date"
            // A year of four digits, as a chip stores: without it, six can be typed.
            max="9999-12-31"
            defaultValue={day || dayOf(now)}
          />
          <button type="submit" className="zre-link-sheet__apply">
            {action}
          </button>
        </div>
      </form>
    </SheetShell>
  );
}
