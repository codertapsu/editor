import { dateChipLabel } from '@codertapsu/editor-core';
import { parseDateQuery } from '@codertapsu/editor-core/date-query';
import type { JSONContent } from '@tiptap/core';

/** At most this many days in the "@" list, after the people. */
export const DATE_LIST_LIMIT = 3;

/** A day "@" offers: drawn as it reads today, stored with its year. */
export interface DateChoice {
  /** The day, `YYYY-MM-DD`: what the chip stores as its id. */
  iso: string;
  /** As formatDateLabel draws it now: "Ngày mai", "Thứ 6, 25/12". */
  label: string;
  /** As the chip stores it: "Thứ 6, 25/12/2026", the same on any later day. */
  stored: string;
}

/**
 * The days what follows "@" may mean, best first, as editor-core's
 * parseDateQuery reads it in the editor's language ("mai" is tomorrow, "t6"
 * Friday, "25/12" the next Christmas Day): at most DATE_LIST_LIMIT.
 */
export function dateChoices(query: string, { locale, now }: { locale: string; now: Date }): DateChoice[] {
  return parseDateQuery(query, { locale, now })
    .slice(0, DATE_LIST_LIMIT)
    .map(({ iso, label }) => ({ iso, label, stored: dateChipLabel(iso, { locale }) }));
}

/**
 * A date chip: editor-core's mention of kind 'date', its id the day and its
 * label the day with its year in the author's language (dateChipLabel). The
 * editor draws it as it reads on the day it is looked at ("Ngày mai"); a
 * reader that shows stored labels shows the day itself, right on any day.
 */
export const dateChip = (iso: string, locale: string): JSONContent => ({
  type: 'mention',
  attrs: { id: iso, label: dateChipLabel(iso, { locale }), kind: 'date' },
});

/**
 * People first, then days, within the list's `limit`: up to DATE_LIST_LIMIT
 * days, and the best one even when people would fill the list, so a query
 * that reads as a day ("@mai" is a name and tomorrow) always offers it.
 */
export function peopleThenDays<P, D>(
  people: readonly P[],
  days: readonly D[],
  limit: number,
): { people: P[]; days: D[] } {
  const shownDays = days.slice(0, Math.min(DATE_LIST_LIMIT, Math.max(1, limit - people.length)));

  return { people: people.slice(0, limit - shownDays.length), days: shownDays };
}
