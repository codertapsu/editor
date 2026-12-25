import type { HistoryEntry } from '../models/history-entry.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { historyTime } from './host-times.js';

/** The most characters a version's name may have, given by hand. */
export const MAX_HISTORY_NAME = 80;

/** A version in the list: the entry, its time of day, and who kept it and why. */
export interface HistoryRow {
  entry: HistoryEntry;
  /** Its time of day in the editor's locale; "No date" for a version whose `at` is none. */
  time: string;
  /** Its author when known, and its name or reason, as one line; '' when it says neither. */
  about: string;
}

/** The versions of one day, headed Today, Yesterday or its date: '' for those with no date. */
export interface HistoryDay {
  label: string;
  rows: HistoryRow[];
}

/**
 * Why a version was kept, as its row says it: the name it was given by hand
 * if any, else its reason; '' for any other reason, which says nothing. Host
 * text: shown as text only.
 */
export function historyReason(entry: HistoryEntry, t: EditorTranslate): string {
  const name = typeof entry.name === 'string' ? Array.from(entry.name.trim()).slice(0, MAX_HISTORY_NAME).join('') : '';
  if (name) {
    return name;
  }
  switch (entry.reason) {
    case 'created':
      return t('rich-editor.history-created', 'Created');
    case 'automatic':
      return t('rich-editor.history-automatic', 'Saved automatically');
    case 'manual':
      return t('rich-editor.history-manual', 'Saved by hand');
    case 'pre-restore':
      return t('rich-editor.history-pre-restore', 'Before a restore');
    default:
      return '';
  }
}

/** A day of the reader's calendar, as a key. */
const dayOf = (date: Date): string => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** How a list writes its times and dates, made once for all its rows: Intl's formatters are slow to make. */
interface HistoryFormats {
  clock: Intl.DateTimeFormat;
  /** A date this year, with its weekday. */
  thisYear: Intl.DateTimeFormat;
  /** A date of another year, with its year. */
  otherYear: Intl.DateTimeFormat;
}

/** Today, Yesterday, or the date: with its weekday this year, and with its year before. */
function historyDay(at: Date, now: Date, formats: HistoryFormats, t: EditorTranslate): string {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayOf(at) === dayOf(now)) {
    return t('rich-editor.history-today', 'Today');
  }
  if (dayOf(at) === dayOf(yesterday)) {
    return t('rich-editor.history-yesterday', 'Yesterday');
  }

  return (at.getFullYear() === now.getFullYear() ? formats.thisYear : formats.otherYear).format(at);
}

/**
 * The versions as the list shows them: by day in the reader's calendar, as
 * seen at `now`, in the order the host lists them (newest first), each with
 * its time of day in `locale`, its author and why it was kept. Versions whose
 * `at` is no date come last, under no heading, each saying so.
 */
export function historyDays(
  entries: readonly HistoryEntry[],
  now: Date,
  locale: string,
  t: EditorTranslate,
): HistoryDay[] {
  const formats: HistoryFormats = {
    clock: new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }),
    thisYear: new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }),
    otherYear: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }),
  };
  const days = new Map<string, HistoryDay>();
  const undated: HistoryRow[] = [];
  for (const entry of entries) {
    const at = historyTime(entry.at);
    const author = typeof entry.author === 'string' ? entry.author.trim() : '';
    const row: HistoryRow = {
      entry,
      time: at ? formats.clock.format(at) : t('rich-editor.history-undated', 'No date'),
      about: [author, historyReason(entry, t)].filter(Boolean).join(' · '),
    };
    if (!at) {
      undated.push(row);
      continue;
    }
    const key = dayOf(at);
    const day = days.get(key) ?? { label: historyDay(at, now, formats, t), rows: [] };
    day.rows.push(row);
    days.set(key, day);
  }

  return undated.length > 0 ? [...days.values(), { label: '', rows: undated }] : [...days.values()];
}
