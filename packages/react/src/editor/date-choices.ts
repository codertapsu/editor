import { dateChipLabel } from '@codertapsu/editor-core';
import { parseDateQuery } from '@codertapsu/editor-core/date-query';

import { DATE_LIST_LIMIT, type DateChoice } from './date-chips.js';

/**
 * The days what follows "@" may mean, best first, as editor-core's
 * parseDateQuery reads it in the editor's language ("mai" is tomorrow, "t6"
 * Friday, "25/12" the next Christmas Day): at most DATE_LIST_LIMIT.
 *
 * Part of the suggestion list's chunk (mobile/suggestion-list.tsx exports
 * it), with editor-core's date-query entry, its words and patterns: the
 * reading of typed days is no part of an app's first load. "@" asks for that
 * chunk to list days, as the list does to draw them; while it can't be had,
 * "@" lists no days, and no list shows.
 */
export function dateChoices(query: string, { locale, now }: { locale: string; now: Date }): DateChoice[] {
  return parseDateQuery(query, { locale, now })
    .slice(0, DATE_LIST_LIMIT)
    .map(({ iso, label }) => ({ iso, label, stored: dateChipLabel(iso, { locale }) }));
}
