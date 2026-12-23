import { dayOf } from './chip-days.js';

/** A day the date sheet offers at once. */
export interface QuickDay {
  name: 'today' | 'tomorrow' | 'next-week';
  /** The day, `YYYY-MM-DD`. */
  iso: string;
}

/** The calendar day `days` after `now`'s, where the reader is. */
const dayAfter = (now: Date, days: number): string =>
  dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));

/**
 * Today, tomorrow, and next week: its Monday, the day "@next week" and "@tuần
 * sau" mean (editor-core's date-query), weeks starting on Monday. On a Sunday
 * that is tomorrow, which is offered once.
 *
 * A file of its own for the date sheet, which loads later: not in the first
 * load with what draws the chips.
 */
export function quickDays(now: Date): QuickDay[] {
  const toMonday = (8 - now.getDay()) % 7 || 7;
  const days: QuickDay[] = [
    { name: 'today', iso: dayAfter(now, 0) },
    { name: 'tomorrow', iso: dayAfter(now, 1) },
  ];
  if (toMonday > 1) {
    days.push({ name: 'next-week', iso: dayAfter(now, toMonday) });
  }

  return days;
}
