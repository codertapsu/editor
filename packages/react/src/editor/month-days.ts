import { isIsoDate } from '@codertapsu/editor-core';

/** A day, `YYYY-MM-DD`, at midnight UTC: a calendar with no daylight saving, where the next day is always one more. */
export const dateOf = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

/** The day a move ends on; the one it began on where that has no four-digit year, which a chip's day needs. */
function dayAt(date: Date, from: string): string {
  const iso = date.toISOString().slice(0, 10);

  return isIsoDate(iso) ? iso : from;
}

function daysInMonth(date: Date): number {
  const last = new Date(date);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);

  return last.getUTCDate();
}

/** Monday 0 to Sunday 6. */
export const weekdayOf = (iso: string): number => (dateOf(iso).getUTCDay() + 6) % 7;

/** The day `by` days later, or earlier. */
export function moveDays(iso: string, by: number): string {
  const date = dateOf(iso);
  date.setUTCDate(date.getUTCDate() + by);

  return dayAt(date, iso);
}

/** The same day `by` months later, or earlier: the last one of a shorter month. */
export function moveMonths(iso: string, by: number): string {
  const date = dateOf(iso);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + by, 1);
  date.setUTCDate(Math.min(day, daysInMonth(date)));

  return dayAt(date, iso);
}

/** The weeks of the day's month, 4 to 6 of them, from Monday: null where another month's day would stand. */
export function weeksOfMonth(iso: string): (string | null)[][] {
  const month = iso.slice(0, 8);
  const before = weekdayOf(`${month}01`);
  const count = daysInMonth(dateOf(iso));

  return Array.from({ length: Math.ceil((before + count) / 7) }, (_week, week) =>
    Array.from({ length: 7 }, (_day, weekday) => {
      const day = week * 7 + weekday - before + 1;

      return day < 1 || day > count ? null : `${month}${String(day).padStart(2, '0')}`;
    }),
  );
}
