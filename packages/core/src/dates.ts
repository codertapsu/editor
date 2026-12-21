import { foldText } from './text/fold.js';

/**
 * Calendar days for date chips: what someone typed after "@" read as days, a day drawn as a short
 * label, and whether it has passed. A day is `YYYY-MM-DD`, with no time and no zone; today is the
 * calendar date `now` falls on where the reader is.
 */

/** What the date helpers need to know about the reader. */
export interface DateOptions {
  /** A BCP 47 tag: Vietnamese ("vi", "vi-VN") draws labels in Vietnamese, any other in English. */
  locale: string;
  /** The moment that is now. Today is the calendar date it falls on in `timeZone`. */
  now: Date;
  /**
   * An IANA time zone ("Asia/Ho_Chi_Minh"); the runtime's own when left out. One the runtime does
   * not know throws a RangeError, as Intl does.
   */
  timeZone?: string;
}

/** A day someone may mean by what they typed. */
export interface DateCandidate {
  /** The day, `YYYY-MM-DD`. */
  iso: string;
  /** The day as formatDateLabel draws it. */
  label: string;
}

const DAY_MS = 86_400_000;
const MAX_CANDIDATES = 6;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Whether the calendar has this day: no 31 April, and 29 February only in a leap year. */
function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  return day <= (month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1]!);
}

/**
 * A day as its count of days from 1970-01-01. The count runs on the UTC calendar, which has no
 * time zone and no daylight saving: a day later is always one more, and no day shifts. Which day
 * today is comes from todayIn alone.
 */
function dayNumber(year: number, month: number, day: number): number {
  const date = new Date(0);
  // setUTCFullYear, unlike Date.UTC, takes a year below 100 as it is.
  date.setUTCFullYear(year, month - 1, day);
  return Math.round(date.getTime() / DAY_MS);
}

/** The year, month (from 1) and day of a day count. */
function dateOf(days: number): [year: number, month: number, day: number] {
  const date = new Date(days * DAY_MS);
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

function isoOf(days: number): string {
  const [year, month, day] = dateOf(days);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day count of a `YYYY-MM-DD` the calendar has, else null. */
function daysOfIso(value: unknown): number | null {
  const match = typeof value === 'string' ? ISO_DATE.exec(value) : null;
  if (!match) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return isRealDate(year, month, day) ? dayNumber(year, month, day) : null;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * Today's day count: the calendar date `now` falls on in `timeZone`, or, with none, in the
 * runtime's zone as Date's local fields read it. Null when `now` is not a valid date.
 */
function todayIn(now: Date, timeZone: string | undefined): number | null {
  if (Number.isNaN(now.getTime())) {
    return null;
  }
  if (timeZone === undefined) {
    return dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(timeZone, format);
  }
  const parts = format.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((each) => each.type === type)?.value);
  return dayNumber(part('year'), part('month'), part('day'));
}

/** Monday 0 to Sunday 6. Day 0, 1970-01-01, was a Thursday. */
const weekdayOf = (days: number) => (((days + 3) % 7) + 7) % 7;

/** The next `weekday` from today, today included. */
const comingWeekday = (today: number, weekday: number) => today + ((weekday - weekdayOf(today) + 7) % 7);

/** `weekday` of the week after this one. Weeks start on Monday, so on a Sunday it is tomorrow's. */
const weekdayNextWeek = (today: number, weekday: number) => today - weekdayOf(today) + 7 + weekday;

const isVietnamese = (locale: string) => /^vi(?:[-_]|$)/i.test(locale);

const VI_WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const EN_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Yesterday, today and tomorrow.
const VI_NEAR = ['Hôm qua', 'Hôm nay', 'Ngày mai'];
const EN_NEAR = ['Yesterday', 'Today', 'Tomorrow'];

function labelOf(days: number, today: number | null, vietnamese: boolean): string {
  if (today !== null) {
    const near = (vietnamese ? VI_NEAR : EN_NEAR)[days - today + 1];
    if (near) {
      return near;
    }
  }

  const [year, month, day] = dateOf(days);
  // The year only when it is not this one; with no valid today, always.
  const thisYear = today !== null && dateOf(today)[0] === year;
  const weekday = weekdayOf(days);
  return vietnamese
    ? `${VI_WEEKDAYS[weekday]}, ${pad(day)}/${pad(month)}${thisYear ? '' : `/${year}`}`
    : `${EN_WEEKDAYS[weekday]} ${day} ${EN_MONTHS[month - 1]}${thisYear ? '' : ` ${year}`}`;
}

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

/**
 * A day as a short label. Vietnamese: "Hôm nay", "Ngày mai", "Hôm qua", else "Thứ 6, 15/12"
 * ("Chủ nhật, 21/12" for a Sunday). English, for any other locale: "Today", "Tomorrow",
 * "Yesterday", else "Fri 15 Dec". The year follows ("/2027", " 2027") only when it is not this
 * one. A value that is not a `YYYY-MM-DD` day comes back as it is.
 */
export function formatDateLabel(iso: string, { locale, now, timeZone }: DateOptions): string {
  const days = daysOfIso(iso);
  return days === null ? iso : labelOf(days, todayIn(now, timeZone), isVietnamese(locale));
}

/**
 * The label a date chip stores: the day with its year and no relative words, "Thứ 6, 25/12/2026" in
 * Vietnamese and "Fri 25 Dec 2026" in English, for any other locale, in formatDateLabel's names
 * ("Chủ nhật, 27/12/2026" for a Sunday). A reader that shows a chip's stored label as it is (the
 * document's text, an older client) shows the same day on any later day, where "Ngày mai" would be
 * wrong by tomorrow, and "Thứ 6, 25/12" by next year. It reads no clock. A value that is not a
 * `YYYY-MM-DD` day comes back as it is.
 */
export function dateChipLabel(iso: string, { locale }: { locale: string }): string {
  const days = daysOfIso(iso);
  return days === null ? iso : labelOf(days, null, isVietnamese(locale));
}

/** Whether the day is before today, in `timeZone` or the runtime's zone. Never for a malformed day. */
export function isOverdue(iso: string, now: Date, { timeZone }: { timeZone?: string } = {}): boolean {
  const days = daysOfIso(iso);
  const today = todayIn(now, timeZone);
  return days !== null && today !== null && days < today;
}

/** Whether `value` is a `YYYY-MM-DD` string of a day the calendar has (no 2027-02-29, no 2027-13-01). */
export function isIsoDate(value: unknown): value is string {
  return daysOfIso(value) !== null;
}
