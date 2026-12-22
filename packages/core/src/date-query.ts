/**
 * `@codertapsu/editor-core/date-query`: what someone typed after "@" read as days, kept apart from
 * the main entry so that its words and patterns load only where days are offered, as an editor's
 * "@" list offers them, and never with what draws a document. The days are drawn and checked by
 * the main entry's formatDateLabel, dateChipLabel, isOverdue and isIsoDate.
 */
import {
  dateOf,
  dayNumber,
  daysOfIso,
  isoOf,
  isRealDate,
  isVietnamese,
  labelOf,
  todayIn,
  weekdayOf,
  type DateOptions,
} from './dates.js';
import { foldText } from './text/fold.js';

export type { DateOptions } from './dates.js';

/** A day someone may mean by what they typed. */
export interface DateCandidate {
  /** The day, `YYYY-MM-DD`. */
  iso: string;
  /** The day as formatDateLabel draws it. */
  label: string;
}

const MAX_CANDIDATES = 6;

/** The next `weekday` from today, today included. */
const comingWeekday = (today: number, weekday: number) => today + ((weekday - weekdayOf(today) + 7) % 7);

/** `weekday` of the week after this one. Weeks start on Monday, so on a Sunday it is tomorrow's. */
const weekdayNextWeek = (today: number, weekday: number) => today - weekdayOf(today) + 7 + weekday;

type Language = 'vi' | 'en';

/** Words that name a day relative to today. */
interface Phrase {
  /** The words as foldText folds them, without spaces: "thu 2" and "thu2" both start "thứ 2". */
  words: string;
  language: Language;
  /** Where its days stand among others: nearer days, then weekdays, then next week's. */
  group: number;
  day: (today: number) => number;
}

// Each weekday's names from Monday: as a number, short, and spelled out.
const VI_WEEKDAY_NAMES = [
  ['thứ 2', 't2', 'thứ hai'],
  ['thứ 3', 't3', 'thứ ba'],
  ['thứ 4', 't4', 'thứ tư'],
  ['thứ 5', 't5', 'thứ năm'],
  ['thứ 6', 't6', 'thứ sáu'],
  ['thứ 7', 't7', 'thứ bảy'],
  ['chủ nhật', 'cn'],
];
const VI_NEXT_WEEK = ['tuần sau', 'tuần tới'];
const EN_WEEKDAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

let phraseList: Phrase[] | undefined;

/** Every phrase, folded once, on first use. */
function phrases(): Phrase[] {
  if (phraseList) {
    return phraseList;
  }

  const list: Phrase[] = [];
  const add = (language: Language, group: number, names: readonly string[], day: Phrase['day']) => {
    for (const name of names) {
      list.push({ words: foldText(name).folded.replace(/\s+/g, ''), language, group, day });
    }
  };

  add('vi', 0, ['hôm nay', 'nay'], (today) => today);
  add('en', 0, ['today'], (today) => today);
  add('vi', 1, ['mai', 'ngày mai'], (today) => today + 1);
  add('en', 1, ['tomorrow'], (today) => today + 1);
  add('vi', 2, ['mốt', 'ngày mốt', 'ngày kia'], (today) => today + 2);
  add('vi', 3, ['hôm qua'], (today) => today - 1);
  add('en', 3, ['yesterday'], (today) => today - 1);
  VI_WEEKDAY_NAMES.forEach((names, weekday) => {
    add('vi', 4, names, (today) => comingWeekday(today, weekday));
    // Either way round: "tuần sau thứ 2", or "thứ 2 tuần sau" as it is more often said.
    const nextWeek = names.flatMap((name) => VI_NEXT_WEEK.flatMap((week) => [`${week} ${name}`, `${name} ${week}`]));
    add('vi', 6, nextWeek, (today) => weekdayNextWeek(today, weekday));
  });
  EN_WEEKDAY_NAMES.forEach((name, weekday) => {
    const names = [name, name.slice(0, 3)];
    const nextWeek = names.map((each) => `next ${each}`);
    add('en', 4, names, (today) => comingWeekday(today, weekday));
    add('en', 6, nextWeek, (today) => weekdayNextWeek(today, weekday));
  });
  add('vi', 5, VI_NEXT_WEEK, (today) => weekdayNextWeek(today, 0));
  add('en', 5, ['next week'], (today) => weekdayNextWeek(today, 0));

  phraseList = list;
  return list;
}

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
// 15/12, 15-12 or 15.12, with a year or not.
const DAY_FIRST = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?$/;
// 2027-12-15.
const YEAR_FIRST = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/;
// 15 dec, 15th december 2027.
const DAY_MONTH_NAME = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)\.?(?:,? (\d{2}|\d{4}))?$/;
// dec 15, december 15th, 2027.
const MONTH_NAME_DAY = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{2}|\d{4}))?$/;

/**
 * Day `day` of `month` in `year` as typed (two digits are this century's: "27" is 2027). With no
 * year, the next such day: this year's if it is today or later, else the first later year that has
 * it, so 29 February waits for a leap year. Null for a day the calendar never has.
 */
function dayOn(day: number, month: number, year: string | undefined, today: number): number | null {
  if (year !== undefined) {
    const full = year.length === 2 ? 2000 + Number(year) : Number(year);
    return isRealDate(full, month, day) ? dayNumber(full, month, day) : null;
  }

  const thisYear = dateOf(today)[0];
  // Eight years reach the next 29 February even across a century that skips one.
  for (let next = thisYear; next <= thisYear + 8; next++) {
    if (isRealDate(next, month, day) && dayNumber(next, month, day) >= today) {
      return dayNumber(next, month, day);
    }
  }
  return null;
}

/** The days a typed date names: numbers day first, the year first, or a day and an English month. */
function typedDates(typed: string, today: number): number[] {
  // "ngày 15/12" is 15/12, and a separator at the end ("15/12/") is the rest still being typed.
  const text = typed.replace(/^ngay /, '').replace(/[\s,./-]+$/, '');

  const dayFirst = DAY_FIRST.exec(text);
  const yearFirst = YEAR_FIRST.exec(text);
  const numbered = dayFirst
    ? dayOn(Number(dayFirst[1]), Number(dayFirst[2]), dayFirst[3], today)
    : yearFirst
      ? dayOn(Number(yearFirst[3]), Number(yearFirst[2]), yearFirst[1], today)
      : null;
  if (numbered !== null) {
    return [numbered];
  }

  const dayMonth = DAY_MONTH_NAME.exec(text);
  const monthDay = MONTH_NAME_DAY.exec(text);
  const [day, month, year] = dayMonth
    ? [dayMonth[1], dayMonth[2], dayMonth[3]]
    : monthDay
      ? [monthDay[2], monthDay[1], monthDay[3]]
      : [];
  if (!day || !month) {
    return [];
  }
  // Any start of a month's name will do while it is typed: "15 ju" is June or July.
  return MONTH_NAMES.flatMap((name, index) => {
    const days = name.startsWith(month) ? dayOn(Number(day), index + 1, year, today) : null;
    return days === null ? [] : [days];
  });
}

const byRank = (a: readonly number[], b: readonly number[]) => {
  const at = a.findIndex((value, index) => value !== b[index]);
  return at === -1 ? 0 : a[at]! - b[at]!;
};

/**
 * The days someone may mean by what they typed after "@", best first, at most six; none when
 * nothing fits. Matched as a search matches, accents and case ignored (foldText), so "thu 6" is
 * "thứ 6"; and the start of a phrase will do: "to" offers today and tomorrow, "th" the weekdays
 * "thứ …". Words of either language match whatever `locale` is; the locale picks the labels'
 * language and puts its own words first.
 *
 * - Vietnamese: "hôm nay", "nay"; "mai", "ngày mai"; "mốt", "ngày mốt", "ngày kia" (in two
 *   days); "hôm qua". "thứ 2" to "thứ 7" (or "thứ hai" to "thứ bảy"), "t2" to "t7", "chủ nhật",
 *   "cn": the next such day, today included. "tuần sau" or "tuần tới" before or after one of
 *   those: that day of next week. "tuần sau" or "tuần tới" alone: next week's Monday.
 * - English: "today", "tomorrow", "yesterday". A weekday's name or its first three letters: the
 *   next such day, today included. "next" and one of those: that day of next week. "next week":
 *   next week's Monday.
 * - Numbers, day first: "15/12", "15-12" or "15.12" is the next 15 December, this year's if it is
 *   today or later, else next year's; "15/12/2027", or "15/12/27" for 2027; "2027-12-15". A day
 *   and an English month, by name or its start: "15 dec", "dec 15", "15 december 2027". Never a
 *   day the calendar lacks, such as 31/02.
 *
 * Weeks start on Monday. Days are calendar days where the reader is: see DateOptions.
 */
export function parseDateQuery(query: string, { locale, now, timeZone }: DateOptions): DateCandidate[] {
  const today = todayIn(now, timeZone);
  const typed = foldText(query).folded.replace(/\s+/g, ' ').trim();
  if (today === null || typed.length === 0) {
    return [];
  }

  const language: Language = isVietnamese(locale) ? 'vi' : 'en';
  const compact = typed.replace(/ /g, '');
  // Ranked by language (the locale's first), a whole phrase before the start of one, the group,
  // then the day itself. A typed date fits no phrase, and goes first.
  const found = typedDates(typed, today).map((days) => ({ days, rank: [0, 0, -1, days] }));
  for (const phrase of phrases()) {
    if (phrase.words.startsWith(compact)) {
      const days = phrase.day(today);
      const rank = [phrase.language === language ? 0 : 1, phrase.words === compact ? 0 : 1, phrase.group, days];
      found.push({ days, rank });
    }
  }
  found.sort((a, b) => byRank(a.rank, b.rank));

  const candidates: DateCandidate[] = [];
  const seen = new Set<number>();
  for (const { days } of found) {
    const iso = isoOf(days);
    // Each day once, by its best rank; never one past what YYYY-MM-DD can write.
    if (seen.has(days) || daysOfIso(iso) === null) {
      continue;
    }
    seen.add(days);
    candidates.push({ iso, label: labelOf(days, today, language === 'vi') });
    if (candidates.length === MAX_CANDIDATES) {
      break;
    }
  }
  return candidates;
}
