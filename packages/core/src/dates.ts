/**
 * Calendar days for date chips: a day drawn as a short label, and whether it has passed. A day is
 * `YYYY-MM-DD`, with no time and no zone; today is the calendar date `now` falls on where the reader
 * is. What someone typed after "@" is read as days by parseDateQuery, in an entry of its own
 * (`@codertapsu/editor-core/date-query`, date-query.ts), which reads its day math from here.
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

// The day math is exported for date-query.ts alone: the package's entry (index.ts) leaves it out.
const DAY_MS = 86_400_000;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Whether the calendar has this day: no 31 April, and 29 February only in a leap year. */
export function isRealDate(year: number, month: number, day: number): boolean {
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
export function dayNumber(year: number, month: number, day: number): number {
  const date = new Date(0);
  // setUTCFullYear, unlike Date.UTC, takes a year below 100 as it is.
  date.setUTCFullYear(year, month - 1, day);
  return Math.round(date.getTime() / DAY_MS);
}

/** The year, month (from 1) and day of a day count. */
export function dateOf(days: number): [year: number, month: number, day: number] {
  const date = new Date(days * DAY_MS);
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

export function isoOf(days: number): string {
  const [year, month, day] = dateOf(days);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day count of a `YYYY-MM-DD` the calendar has, else null. */
export function daysOfIso(value: unknown): number | null {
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
export function todayIn(now: Date, timeZone: string | undefined): number | null {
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
export const weekdayOf = (days: number) => (((days + 3) % 7) + 7) % 7;

export const isVietnamese = (locale: string) => /^vi(?:[-_]|$)/i.test(locale);

const VI_WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const EN_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Yesterday, today and tomorrow.
const VI_NEAR = ['Hôm qua', 'Hôm nay', 'Ngày mai'];
const EN_NEAR = ['Yesterday', 'Today', 'Tomorrow'];

export function labelOf(days: number, today: number | null, vietnamese: boolean): string {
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
