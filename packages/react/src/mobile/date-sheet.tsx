import { dateChipLabel, formatDateLabel } from '@codertapsu/editor-core';
import { textLanguage } from '@codertapsu/editor-render';
import { useEffect, useRef, useState } from 'react';

import { dayOf } from '../editor/chip-days.js';
import { quickDays } from '../editor/quick-days.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { MonthCalendar } from './month-calendar.js';
import { SheetShell } from './sheet-shell.js';

interface DateSheetProps {
  /** The chip's day, `YYYY-MM-DD`, which the calendar opens on; '' for a new chip. */
  day: string;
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
 * A day for a date chip, chosen with one press: today, tomorrow or next week
 * side by side, each with its day written out, or any other in the calendar
 * under them.
 *
 * A modal dialog on SheetShell, opened with a phone's keyboard down, as the
 * "+" sheet is. Focus starts on the first day.
 */
export function DateSheet({ day, locale, container, onChoose, onClose, translate: t }: DateSheetProps) {
  // As the sheet opened: its days are written out, and stay those past midnight.
  const [now] = useState(() => new Date());
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('.zre-sheet__item')?.focus({ preventScroll: true });
  }, []);

  return (
    <SheetShell
      title={t('rich-editor.insert-date', 'Date')}
      container={container}
      size="tall"
      panelRef={panel}
      onClose={onClose}
      translate={t}>
      <ul className="zre-sheet__list zre-date-sheet__days">
        {quickDays(now).map(({ name, iso }) => (
          <li key={name}>
            <button type="button" className="zre-sheet__item" data-day={iso} onClick={() => onChoose(iso)}>
              <span>
                {name === 'next-week'
                  ? t('rich-editor.date-next-week', 'Next week')
                  : formatDateLabel(iso, { locale, now })}
              </span>
              {/* Without its year, the last five characters: a week from now needs none. */}
              <small>{dateChipLabel(iso, { locale }).slice(0, -5)}</small>
            </button>
          </li>
        ))}
      </ul>
      <MonthCalendar
        label={t('rich-editor.date-other', 'Another day')}
        day={day}
        today={dayOf(now)}
        language={textLanguage(locale)}
        onChoose={onChoose}
        translate={t}
      />
    </SheetShell>
  );
}
