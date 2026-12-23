import type { TextLanguage } from '@codertapsu/editor-render';
import { type KeyboardEvent as ReactKeyboardEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { dateOf, moveDays, moveMonths, weekdayOf, weeksOfMonth } from '../editor/month-days.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';

interface MonthCalendarProps {
  /** Its name, for a screen reader. */
  label: string;
  /** The day it is opened to change, `YYYY-MM-DD`: marked, in the month shown first. '' for none: today's month. */
  day: string;
  today: string;
  language: TextLanguage;
  onChoose: (iso: string) => void;
  translate: EditorTranslate;
}

// Any seven days from a Monday.
const A_WEEK = Array.from({ length: 7 }, (_, weekday) => moveDays('2024-01-01', weekday));

/** Where a key moves to from a day, as in any grid of dates; with Shift, a year for the page keys. */
const MOVES: Readonly<Record<string, (iso: string, shift: boolean) => string>> = {
  ArrowLeft: (iso) => moveDays(iso, -1),
  ArrowRight: (iso) => moveDays(iso, 1),
  ArrowUp: (iso) => moveDays(iso, -7),
  ArrowDown: (iso) => moveDays(iso, 7),
  Home: (iso) => moveDays(iso, -weekdayOf(iso)),
  End: (iso) => moveDays(iso, 6 - weekdayOf(iso)),
  PageUp: (iso, shift) => moveMonths(iso, shift ? -12 : -1),
  PageDown: (iso, shift) => moveMonths(iso, shift ? 12 : 1),
};

/** How the calendar writes its days: the browser's own names for them, in the editor's language. */
function namesIn(language: TextLanguage) {
  // Days before months in English too, as a chip has them ("Fri 25 Dec 2026").
  const locale = language === 'vi' ? 'vi' : 'en-GB';
  const format = (options: Intl.DateTimeFormatOptions) => {
    const { format: write } = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });

    return (iso: string) => write(dateOf(iso));
  };
  const month = format({ month: 'long', year: 'numeric' });

  return {
    day: format({ dateStyle: 'full' }),
    month: (iso: string) => month(iso).replace(/^./u, (letter) => letter.toUpperCase()),
    weekday: format({ weekday: 'long' }),
    // "T2" and "CN", but "Mon": an English "M" or "T" can be two days.
    weekdayShort: format({ weekday: language === 'vi' ? 'narrow' : 'short' }),
  };
}

/**
 * A month of days, a press or Enter on one of which chooses it. The editor's
 * own on every device, since a browser's can't be counted on: an iPhone opens
 * none when asked, and the web view of some Android apps has none at all, not
 * even for a date field that is tapped.
 *
 * To a keyboard and a screen reader it is a grid of dates: one stop for Tab,
 * and from there the arrows, Home and End for the week, and PageUp and
 * PageDown for the month, or the year with Shift. Each day has its whole name.
 *
 * It keeps the room of six weeks, the most a month has (editor.scss), so that
 * nothing moves under a finger that goes through the months.
 */
export function MonthCalendar({ label, day, today, language, onChoose, translate: t }: MonthCalendarProps) {
  // The day Tab goes to; the month shown is its month.
  const [cursor, setCursor] = useState(day || today);
  const names = useMemo(() => namesIn(language), [language]);
  const grid = useRef<HTMLTableElement>(null);
  const focusMoves = useRef(false);
  const monthId = useId();

  useLayoutEffect(() => {
    if (focusMoves.current) {
      focusMoves.current = false;
      grid.current?.querySelector<HTMLElement>(`[data-day="${cursor}"]`)?.focus();
    }
  }, [cursor]);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const move = MOVES[event.key];
    if (!move || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    // Not the sheet's scrolling too.
    event.preventDefault();
    const next = move(cursor, event.shiftKey);
    if (next !== cursor) {
      focusMoves.current = true;
      setCursor(next);
    }
  };

  return (
    <div className="zre-calendar" role="group" aria-label={label}>
      <div className="zre-calendar__header">
        <button
          type="button"
          className="zre-calendar__turn"
          aria-label={t('rich-editor.month-previous', 'Previous month')}
          onClick={() => setCursor(moveMonths(cursor, -1))}>
          <Icon name="chevron_left" />
        </button>
        <strong id={monthId} className="zre-calendar__month" aria-live="polite">
          {names.month(cursor)}
        </strong>
        <button
          type="button"
          className="zre-calendar__turn"
          aria-label={t('rich-editor.month-next', 'Next month')}
          onClick={() => setCursor(moveMonths(cursor, 1))}>
          <Icon name="chevron_right" />
        </button>
      </div>
      <div className="zre-calendar__weeks">
        <table ref={grid} role="grid" aria-labelledby={monthId} onKeyDown={onKeyDown}>
          <thead>
            <tr>
              {A_WEEK.map((iso) => (
                <th key={iso} scope="col" abbr={names.weekday(iso)}>
                  {names.weekdayShort(iso)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeksOfMonth(cursor).map((week, row) => (
              <tr key={row}>
                {week.map((iso, weekday) => (
                  <td key={weekday} role="gridcell" aria-selected={iso !== null && iso === day ? true : undefined}>
                    {iso && (
                      <button
                        type="button"
                        className="zre-calendar__day"
                        data-day={iso}
                        tabIndex={iso === cursor ? 0 : -1}
                        aria-label={names.day(iso)}
                        aria-current={iso === today ? 'date' : undefined}
                        onClick={() => onChoose(iso)}>
                        <span>{Number(iso.slice(8))}</span>
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
