// @vitest-environment node
import { afterEach, describe, expect, it, vi as vitest } from 'vitest';

import { parseDateQuery } from '../src/date-query.js';
import { dateChipLabel, formatDateLabel, isIsoDate, isOverdue, type DateOptions } from '../src/index.js';

// Fixed moments, in the runtime's own zone: Monday 21 and Sunday 27 December 2026.
const MONDAY = new Date(2026, 11, 21, 10, 30);
const SUNDAY = new Date(2026, 11, 27, 10, 30);
const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 10, 30);

const vi = (now: Date = MONDAY): DateOptions => ({ locale: 'vi', now });
const en = (now: Date = MONDAY): DateOptions => ({ locale: 'en', now });
/** The days a query offers, best first. */
const days = (query: string, options: DateOptions) => parseDateQuery(query, options).map(({ iso }) => iso);

describe('parseDateQuery', () => {
  describe('Vietnamese words', () => {
    it.each([
      ['hôm nay', '2026-12-21'],
      ['hom nay', '2026-12-21'],
      ['HÔM NAY', '2026-12-21'],
      ['nay', '2026-12-21'],
      ['mai', '2026-12-22'],
      ['ngày mai', '2026-12-22'],
      ['ngay mai', '2026-12-22'],
      ['mốt', '2026-12-23'],
      ['mot', '2026-12-23'],
      ['ngày mốt', '2026-12-23'],
      ['ngày kia', '2026-12-23'],
      ['hôm qua', '2026-12-20'],
    ])('"%s" is %s', (query, iso) => {
      expect(days(query, vi())).toEqual([iso]);
      expect(days(query, en())).toEqual([iso]);
    });

    it('labels them in the locale’s language', () => {
      expect(parseDateQuery('mai', vi())).toEqual([{ iso: '2026-12-22', label: 'Ngày mai' }]);
      expect(parseDateQuery('mai', en())).toEqual([{ iso: '2026-12-22', label: 'Tomorrow' }]);
      expect(parseDateQuery('ngày kia', vi())).toEqual([{ iso: '2026-12-23', label: 'Thứ 4, 23/12' }]);
    });
  });

  describe('English words', () => {
    it.each([
      ['today', '2026-12-21'],
      ['TODAY', '2026-12-21'],
      ['tomorrow', '2026-12-22'],
      ['yesterday', '2026-12-20'],
    ])('"%s" is %s', (query, iso) => {
      expect(days(query, en())).toEqual([iso]);
      expect(days(query, vi())).toEqual([iso]);
    });
  });

  describe('the start of a phrase', () => {
    it('offers today and tomorrow for "to"', () => {
      expect(parseDateQuery('to', en())).toEqual([
        { iso: '2026-12-21', label: 'Today' },
        { iso: '2026-12-22', label: 'Tomorrow' },
      ]);
      expect(parseDateQuery('to', vi())).toEqual([
        { iso: '2026-12-21', label: 'Hôm nay' },
        { iso: '2026-12-22', label: 'Ngày mai' },
      ]);
    });

    it('offers the weekdays "thứ …" for "th", soonest first', () => {
      expect(parseDateQuery('th', vi())).toEqual([
        { iso: '2026-12-21', label: 'Hôm nay' },
        { iso: '2026-12-22', label: 'Ngày mai' },
        { iso: '2026-12-23', label: 'Thứ 4, 23/12' },
        { iso: '2026-12-24', label: 'Thứ 5, 24/12' },
        { iso: '2026-12-25', label: 'Thứ 6, 25/12' },
        { iso: '2026-12-26', label: 'Thứ 7, 26/12' },
      ]);
      expect(days('thứ', vi(at(2026, 12, 24)))).toEqual([
        '2026-12-24',
        '2026-12-25',
        '2026-12-26',
        '2026-12-28',
        '2026-12-29',
        '2026-12-30',
      ]);
    });

    it('puts the locale’s own words first', () => {
      // English: Thursday, then the Vietnamese "thứ …" days.
      expect(days('th', en())).toEqual([
        '2026-12-24',
        '2026-12-21',
        '2026-12-22',
        '2026-12-23',
        '2026-12-25',
        '2026-12-26',
      ]);
      expect(parseDateQuery('th', en())[0]).toEqual({ iso: '2026-12-24', label: 'Thu 24 Dec' });
      // "m" starts "mai" and "mốt", and the English Monday.
      expect(days('m', vi())).toEqual(['2026-12-22', '2026-12-23', '2026-12-21']);
      expect(days('m', en())).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    });

    it('puts a whole phrase before the phrases it starts', () => {
      // Next week's Monday, then the days of next week.
      const nextWeek = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];

      expect(days('tuần sau', vi())).toEqual(nextWeek);
      expect(days('next', en())).toEqual(nextWeek);
      // "thứ 6" is this Friday; "thứ 6 tuần sau", which it starts, next week's.
      expect(days('thứ 6', vi())).toEqual(['2026-12-25', '2027-01-01']);
    });

    it('offers six days at most, each once', () => {
      for (const query of ['t', 'th', 'thu', 'n', 'next', 'tuần', 'c', 's']) {
        for (const options of [vi(), en(), vi(SUNDAY), en(SUNDAY)]) {
          const offered = days(query, options);
          expect(offered.length).toBeLessThanOrEqual(6);
          expect(new Set(offered).size).toBe(offered.length);
        }
      }
      expect(days('t', vi())).toHaveLength(6);
    });

    it('ignores spaces inside a phrase', () => {
      expect(days('thu2', vi())).toEqual(days('thứ 2', vi()));
      expect(days('tuansau', vi())).toEqual(days('tuần sau', vi()));
      expect(days('  thứ   6  ', vi())).toEqual(['2026-12-25', '2027-01-01']);
    });
  });

  describe('weekdays', () => {
    it.each([
      ['2026-12-21', ['thứ 2', 't2', 'thứ hai', 'thu 2'], ['monday', 'mon']],
      ['2026-12-22', ['thứ 3', 't3', 'thứ ba'], ['tuesday', 'tue']],
      ['2026-12-23', ['thứ 4', 't4', 'thứ tư'], ['wednesday', 'wed']],
      ['2026-12-24', ['thứ 5', 't5', 'thứ năm'], ['thursday', 'thu']],
      ['2026-12-25', ['thứ 6', 't6', 'thứ sáu'], ['friday', 'fri']],
      ['2026-12-26', ['thứ 7', 'T7', 'thứ bảy'], ['saturday', 'sat']],
      ['2026-12-27', ['chủ nhật', 'CN', 'chu nhat'], ['sunday', 'sun']],
    ])('the next %s on a Monday: %j, %j', (iso, vietnamese, english) => {
      // First in the locale's language, and among the days offered in the other.
      for (const query of vietnamese) {
        expect(days(query, vi())[0], query).toBe(iso);
        expect(days(query, en()), query).toContain(iso);
      }
      for (const query of english) {
        expect(days(query, en())[0], query).toBe(iso);
        expect(days(query, vi()), query).toContain(iso);
      }
    });

    it('is today when today is that day, a Sunday included', () => {
      expect(days('thứ 2', vi())[0]).toBe('2026-12-21');
      expect(days('monday', en())[0]).toBe('2026-12-21');
      expect(days('cn', vi(SUNDAY))[0]).toBe('2026-12-27');
      expect(days('chủ nhật', vi(SUNDAY))[0]).toBe('2026-12-27');
      expect(days('sunday', en(SUNDAY))[0]).toBe('2026-12-27');
      expect(days('t2', vi(SUNDAY))[0]).toBe('2026-12-28');
      expect(days('t7', vi(SUNDAY))[0]).toBe('2027-01-02');
      expect(days('sat', en(SUNDAY))[0]).toBe('2027-01-02');
    });

    it('offers the same day of next week after it in Vietnamese, where "thứ 6 tuần sau" starts so', () => {
      expect(days('thứ 6', vi())).toEqual(['2026-12-25', '2027-01-01']);
      expect(days('fri', en())).toEqual(['2026-12-25']);
    });
  });

  describe('next week, Monday to Sunday', () => {
    it.each([
      ['tuần sau', '2026-12-28', '2026-12-28'],
      ['tuần tới', '2026-12-28', '2026-12-28'],
      ['next week', '2026-12-28', '2026-12-28'],
      ['tuần sau thứ 2', '2026-12-28', '2026-12-28'],
      ['tuần sau t3', '2026-12-29', '2026-12-29'],
      ['thứ 6 tuần sau', '2027-01-01', '2027-01-01'],
      ['thứ sáu tuần tới', '2027-01-01', '2027-01-01'],
      ['tuần tới chủ nhật', '2027-01-03', '2027-01-03'],
      ['cn tuần sau', '2027-01-03', '2027-01-03'],
      ['next monday', '2026-12-28', '2026-12-28'],
      ['next fri', '2027-01-01', '2027-01-01'],
      ['next sunday', '2027-01-03', '2027-01-03'],
    ])('"%s" is %s from a Monday and %s from the Sunday after', (query, fromMonday, fromSunday) => {
      expect(days(query, vi())[0]).toBe(fromMonday);
      expect(days(query, en(SUNDAY))[0]).toBe(fromSunday);
    });

    it('starts the day after a Sunday', () => {
      expect(parseDateQuery('tuần sau', vi(SUNDAY))[0]).toEqual({ iso: '2026-12-28', label: 'Ngày mai' });
      expect(parseDateQuery('next monday', en(SUNDAY))[0]).toEqual({ iso: '2026-12-28', label: 'Tomorrow' });
    });
  });

  describe('numbers, day first', () => {
    it.each([
      ['15/12', '2027-12-15'],
      ['15-12', '2027-12-15'],
      ['15.12', '2027-12-15'],
      ['25/12', '2026-12-25'],
      ['21/12', '2026-12-21'],
      ['1/2', '2027-02-01'],
      ['01/02', '2027-02-01'],
      ['15/12/2027', '2027-12-15'],
      ['15.12.2027', '2027-12-15'],
      ['15/12/27', '2027-12-15'],
      ['15/12/2020', '2020-12-15'],
      ['2027-12-15', '2027-12-15'],
      ['2027/1/5', '2027-01-05'],
      ['ngày 15/12', '2027-12-15'],
      ['15/12/', '2027-12-15'],
    ])('"%s" is %s on 21 December 2026', (query, iso) => {
      expect(days(query, vi())).toEqual([iso]);
      expect(days(query, en())).toEqual([iso]);
    });

    it('takes this year’s day from today on, and next year’s before', () => {
      expect(days('20/12', vi())).toEqual(['2027-12-20']);
      expect(parseDateQuery('21/12', vi())).toEqual([{ iso: '2026-12-21', label: 'Hôm nay' }]);
      expect(parseDateQuery('22/12', en())).toEqual([{ iso: '2026-12-22', label: 'Tomorrow' }]);
      expect(parseDateQuery('15/12', vi())).toEqual([{ iso: '2027-12-15', label: 'Thứ 4, 15/12/2027' }]);
      expect(parseDateQuery('15/12', en())).toEqual([{ iso: '2027-12-15', label: 'Wed 15 Dec 2027' }]);
    });

    it('waits for a leap year for 29 February', () => {
      expect(days('29/02', vi())).toEqual(['2028-02-29']);
      expect(days('29/02/2028', vi())).toEqual(['2028-02-29']);
      expect(days('29/02/2000', vi())).toEqual(['2000-02-29']);
      expect(days('29/02', vi(at(2028, 2, 29)))).toEqual(['2028-02-29']);
      expect(days('29/02', vi(at(2028, 3, 1)))).toEqual(['2032-02-29']);
      // 2100 is not a leap year: eight years from 2096.
      expect(days('29/02', vi(at(2096, 3, 1)))).toEqual(['2104-02-29']);
    });

    it.each([
      '31/02',
      '30/02/2028',
      '29/02/2027',
      '29/02/2100',
      '31/04',
      '31/11/2027',
      '00/12',
      '32/01',
      '15/13',
      '15/0',
      '2027-02-29',
      '2027-13-01',
      '15/12/2',
      '15/12/202',
      '15/12/20271',
      '12/15',
    ])('rejects "%s"', (query) => {
      expect(parseDateQuery(query, vi())).toEqual([]);
    });
  });

  describe('English months', () => {
    it.each([
      ['15 dec', '2027-12-15'],
      ['dec 15', '2027-12-15'],
      ['15 Dec', '2027-12-15'],
      ['15 december', '2027-12-15'],
      ['december 15', '2027-12-15'],
      ['15 december 2027', '2027-12-15'],
      ['december 15, 2027', '2027-12-15'],
      ['Dec. 15 2027', '2027-12-15'],
      ['15 dec 27', '2027-12-15'],
      ['dec 15th', '2027-12-15'],
      ['1st jan', '2027-01-01'],
      ['25 dec', '2026-12-25'],
      ['29 feb', '2028-02-29'],
      ['15 decem', '2027-12-15'],
    ])('"%s" is %s', (query, iso) => {
      expect(days(query, en())).toEqual([iso]);
      expect(days(query, vi())).toEqual([iso]);
    });

    it('offers every month a name’s start fits, soonest first', () => {
      expect(days('15 ju', en())).toEqual(['2027-06-15', '2027-07-15']);
      expect(days('15 ma', en(at(2027, 4, 1)))).toEqual(['2027-05-15', '2028-03-15']);
    });

    it('rejects a day the month lacks, and a word that is no month', () => {
      expect(parseDateQuery('31 feb', en())).toEqual([]);
      expect(parseDateQuery('31 apr 2027', en())).toEqual([]);
      expect(parseDateQuery('15 xyz', en())).toEqual([]);
      expect(parseDateQuery('dec', en())).toEqual([]);
    });
  });

  it('crosses months, years and leap days', () => {
    // Thursday 31 December 2026.
    expect(parseDateQuery('mai', vi(at(2026, 12, 31)))).toEqual([{ iso: '2027-01-01', label: 'Ngày mai' }]);
    expect(parseDateQuery('mốt', vi(at(2026, 12, 31)))).toEqual([{ iso: '2027-01-02', label: 'Thứ 7, 02/01/2027' }]);
    expect(parseDateQuery('mốt', en(at(2026, 12, 31)))).toEqual([{ iso: '2027-01-02', label: 'Sat 2 Jan 2027' }]);
    expect(parseDateQuery('hôm qua', vi(at(2027, 1, 1)))).toEqual([{ iso: '2026-12-31', label: 'Hôm qua' }]);
    expect(days('mai', vi(at(2026, 4, 30)))).toEqual(['2026-05-01']);
    expect(days('mai', vi(at(2028, 2, 28)))).toEqual(['2028-02-29']);
    expect(days('mốt', vi(at(2028, 2, 28)))).toEqual(['2028-03-01']);
    expect(days('mai', vi(at(2027, 2, 28)))).toEqual(['2027-03-01']);
    // From Tuesday 29 December, the coming Monday and next week's are the same day.
    expect(days('t2', vi(at(2026, 12, 29)))).toEqual(['2027-01-04']);
  });

  it('labels every day it offers as formatDateLabel does', () => {
    for (const query of ['t', 'th', 'n', 'next', 'm', 'c', '15/12', '15 ju', 'tuần']) {
      for (const options of [vi(), en(), vi(SUNDAY), en(SUNDAY)]) {
        for (const { iso, label } of parseDateQuery(query, options)) {
          expect(label).toBe(formatDateLabel(iso, options));
        }
      }
    }
  });

  it.each(['', '   ', 'xyz', '@', 'thứ 8', 't8', 't1', 'Nguyễn Văn An', '15', '2027'])(
    'offers nothing for "%s"',
    (query) => {
      expect(parseDateQuery(query, vi())).toEqual([]);
      expect(parseDateQuery(query, en())).toEqual([]);
    },
  );

  it('offers nothing when now is not a date', () => {
    expect(parseDateQuery('mai', vi(new Date(Number.NaN)))).toEqual([]);
  });
});

describe('formatDateLabel', () => {
  it('draws Vietnamese labels', () => {
    expect(formatDateLabel('2026-12-21', vi())).toBe('Hôm nay');
    expect(formatDateLabel('2026-12-22', vi())).toBe('Ngày mai');
    expect(formatDateLabel('2026-12-20', vi())).toBe('Hôm qua');
    expect(formatDateLabel('2026-12-25', vi())).toBe('Thứ 6, 25/12');
    expect(formatDateLabel('2026-12-27', vi())).toBe('Chủ nhật, 27/12');
    expect(formatDateLabel('2026-12-19', vi())).toBe('Thứ 7, 19/12');
    expect(formatDateLabel('2026-03-02', vi())).toBe('Thứ 2, 02/03');
    expect(formatDateLabel('2027-01-01', vi())).toBe('Thứ 6, 01/01/2027');
    expect(formatDateLabel('2025-12-21', vi())).toBe('Chủ nhật, 21/12/2025');
  });

  it('draws English labels for any other locale', () => {
    expect(formatDateLabel('2026-12-21', en())).toBe('Today');
    expect(formatDateLabel('2026-12-22', en())).toBe('Tomorrow');
    expect(formatDateLabel('2026-12-20', en())).toBe('Yesterday');
    expect(formatDateLabel('2026-12-25', en())).toBe('Fri 25 Dec');
    expect(formatDateLabel('2026-12-27', en())).toBe('Sun 27 Dec');
    expect(formatDateLabel('2026-03-02', en())).toBe('Mon 2 Mar');
    expect(formatDateLabel('2027-01-01', en())).toBe('Fri 1 Jan 2027');
    expect(formatDateLabel('2025-12-21', en())).toBe('Sun 21 Dec 2025');
  });

  it('reads the language from the locale’s tag', () => {
    for (const locale of ['vi', 'vi-VN', 'VI', 'vi_VN']) {
      expect(formatDateLabel('2026-12-25', { locale, now: MONDAY })).toBe('Thứ 6, 25/12');
    }
    for (const locale of ['en', 'en-GB', 'fr', 'vie', '']) {
      expect(formatDateLabel('2026-12-25', { locale, now: MONDAY })).toBe('Fri 25 Dec');
    }
  });

  it('crosses into a new year: tomorrow is tomorrow, and later days carry their year', () => {
    expect(formatDateLabel('2027-01-01', vi(at(2026, 12, 31)))).toBe('Ngày mai');
    expect(formatDateLabel('2027-01-02', en(at(2026, 12, 31)))).toBe('Sat 2 Jan 2027');
    expect(formatDateLabel('2026-12-31', en(at(2027, 1, 1)))).toBe('Yesterday');
    expect(formatDateLabel('2026-12-30', vi(at(2027, 1, 1)))).toBe('Thứ 4, 30/12/2026');
  });

  it('gives back a value that is not a day as it is', () => {
    for (const value of ['2026-02-30', 'tomorrow', '', '2026-1-5']) {
      expect(formatDateLabel(value, vi())).toBe(value);
    }
  });

  it('writes the year when now is not a date', () => {
    expect(formatDateLabel('2026-12-25', vi(new Date(Number.NaN)))).toBe('Thứ 6, 25/12/2026');
  });
});

describe('dateChipLabel', () => {
  afterEach(() => {
    vitest.useRealTimers();
  });

  it('never comes back as today, tomorrow or yesterday, whatever the clock says', () => {
    vitest.useFakeTimers({ now: MONDAY });

    expect(dateChipLabel('2026-12-21', { locale: 'vi' })).toBe('Thứ 2, 21/12/2026');
    expect(dateChipLabel('2026-12-22', { locale: 'vi' })).toBe('Thứ 3, 22/12/2026');
    expect(dateChipLabel('2026-12-20', { locale: 'vi' })).toBe('Chủ nhật, 20/12/2026');
    expect(dateChipLabel('2026-12-21', { locale: 'en' })).toBe('Mon 21 Dec 2026');
    expect(dateChipLabel('2026-12-22', { locale: 'en' })).toBe('Tue 22 Dec 2026');
    expect(dateChipLabel('2026-12-20', { locale: 'en' })).toBe('Sun 20 Dec 2026');
  });

  it('never comes back as a relative word around the real today either', () => {
    const today = new Date();
    for (const offset of [-1, 0, 1]) {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      const iso = [day.getFullYear(), day.getMonth() + 1, day.getDate()]
        .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0'))
        .join('-');

      expect(dateChipLabel(iso, { locale: 'vi' })).toMatch(/^(Thứ [2-7]|Chủ nhật), \d{2}\/\d{2}\/\d{4}$/);
      expect(dateChipLabel(iso, { locale: 'en' })).toMatch(/^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    }
  });

  it('writes the year even for a day of this year', () => {
    vitest.useFakeTimers({ now: MONDAY });

    expect(dateChipLabel('2026-12-25', { locale: 'vi' })).toBe('Thứ 6, 25/12/2026');
    expect(dateChipLabel('2026-03-02', { locale: 'vi' })).toBe('Thứ 2, 02/03/2026');
    expect(dateChipLabel('2026-12-25', { locale: 'en' })).toBe('Fri 25 Dec 2026');
    expect(dateChipLabel('2026-03-02', { locale: 'en' })).toBe('Mon 2 Mar 2026');
    expect(dateChipLabel('2027-01-01', { locale: 'en' })).toBe('Fri 1 Jan 2027');
  });

  it('names a Sunday as formatDateLabel does', () => {
    expect(dateChipLabel('2026-12-27', { locale: 'vi' })).toBe('Chủ nhật, 27/12/2026');
    expect(dateChipLabel('2026-12-27', { locale: 'en' })).toBe('Sun 27 Dec 2026');
    expect(dateChipLabel('2026-12-27', { locale: 'vi' })).toBe(
      formatDateLabel('2026-12-27', { locale: 'vi', now: new Date(Number.NaN) }),
    );
  });

  it('reads the language from the locale’s tag', () => {
    for (const locale of ['vi', 'vi-VN', 'VI', 'vi_VN']) {
      expect(dateChipLabel('2026-12-25', { locale })).toBe('Thứ 6, 25/12/2026');
    }
    for (const locale of ['en', 'en-GB', 'fr', 'vie', '']) {
      expect(dateChipLabel('2026-12-25', { locale })).toBe('Fri 25 Dec 2026');
    }
  });

  it('gives back a value that is not a day as it is', () => {
    for (const value of ['2026-02-30', 'tomorrow', '', '2026-1-5', ' 2026-12-25']) {
      expect(dateChipLabel(value, { locale: 'vi' })).toBe(value);
      expect(dateChipLabel(value, { locale: 'en' })).toBe(value);
    }
  });
});

describe('isOverdue', () => {
  it('is true only for a day before today', () => {
    expect(isOverdue('2026-12-20', MONDAY)).toBe(true);
    expect(isOverdue('2025-12-31', MONDAY)).toBe(true);
    expect(isOverdue('2026-12-21', MONDAY)).toBe(false);
    expect(isOverdue('2026-12-22', MONDAY)).toBe(false);
  });

  it('follows the local date from the first second of the day to the last', () => {
    for (const now of [new Date(2026, 11, 21, 0, 0, 1), new Date(2026, 11, 21, 23, 59, 59)]) {
      expect(isOverdue('2026-12-20', now)).toBe(true);
      expect(isOverdue('2026-12-21', now)).toBe(false);
    }
  });

  it('is never true for a value that is not a day, or when now is not a date', () => {
    expect(isOverdue('2026-02-30', MONDAY)).toBe(false);
    expect(isOverdue('yesterday', MONDAY)).toBe(false);
    expect(isOverdue('2026-12-20', new Date(Number.NaN))).toBe(false);
  });
});

describe('time zones', () => {
  // 18:00 UTC on 20 December 2026: already 21 December in Bangkok (UTC+7).
  const now = new Date('2026-12-20T18:00:00Z');
  const bangkok = { locale: 'en', now, timeZone: 'Asia/Bangkok' };
  const utc = { locale: 'en', now, timeZone: 'UTC' };

  it('reads today in the zone it is given', () => {
    expect(parseDateQuery('today', bangkok)).toEqual([{ iso: '2026-12-21', label: 'Today' }]);
    expect(parseDateQuery('today', utc)).toEqual([{ iso: '2026-12-20', label: 'Today' }]);
    expect(parseDateQuery('tomorrow', bangkok)).toEqual([{ iso: '2026-12-22', label: 'Tomorrow' }]);
    expect(parseDateQuery('tomorrow', utc)).toEqual([{ iso: '2026-12-21', label: 'Tomorrow' }]);
    expect(parseDateQuery('hôm nay', { ...bangkok, locale: 'vi' })).toEqual([{ iso: '2026-12-21', label: 'Hôm nay' }]);
    // A zone behind UTC: still the 20th in Los Angeles at 05:00 UTC on the 21st.
    expect(
      days('today', { locale: 'en', now: new Date('2026-12-21T05:00:00Z'), timeZone: 'America/Los_Angeles' }),
    ).toEqual(['2026-12-20']);
  });

  it('labels and judges days by that today', () => {
    expect(formatDateLabel('2026-12-21', bangkok)).toBe('Today');
    expect(formatDateLabel('2026-12-21', utc)).toBe('Tomorrow');
    expect(formatDateLabel('2026-12-20', bangkok)).toBe('Yesterday');
    expect(formatDateLabel('2026-12-20', utc)).toBe('Today');
    expect(isOverdue('2026-12-20', now, { timeZone: 'Asia/Bangkok' })).toBe(true);
    expect(isOverdue('2026-12-20', now, { timeZone: 'UTC' })).toBe(false);
  });

  it('defaults to the runtime’s own zone', () => {
    const runtime = Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const moment of [now, MONDAY, new Date(2026, 11, 21, 0, 0, 1), new Date(2026, 11, 21, 23, 59, 59)]) {
      expect(days('today', { locale: 'en', now: moment })).toEqual(
        days('today', { locale: 'en', now: moment, timeZone: runtime }),
      );
      expect(isOverdue('2026-12-20', moment)).toBe(isOverdue('2026-12-20', moment, { timeZone: runtime }));
    }
  });

  it('throws for a zone the runtime does not know, as Intl does', () => {
    expect(() => parseDateQuery('today', { ...utc, timeZone: 'Not/A_Zone' })).toThrow(RangeError);
    expect(() => isOverdue('2026-12-20', now, { timeZone: 'Not/A_Zone' })).toThrow(RangeError);
  });
});

describe('isIsoDate', () => {
  it.each(['2026-12-21', '2028-02-29', '2000-02-29', '2026-04-30', '0001-01-01', '9999-12-31'])(
    'accepts %s',
    (value) => {
      expect(isIsoDate(value)).toBe(true);
    },
  );

  it.each([
    '2027-02-29',
    '2100-02-29',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    '2026-12-32',
    '2026-12-00',
    '2026-1-5',
    '26-12-21',
    '2026/12/21',
    ' 2026-12-21',
    '2026-12-21T00:00',
    '',
  ])('rejects %j', (value) => {
    expect(isIsoDate(value)).toBe(false);
  });

  it('rejects what is not a string', () => {
    for (const value of [null, undefined, 20261221, new Date(2026, 11, 21), {}, ['2026-12-21']]) {
      expect(isIsoDate(value)).toBe(false);
    }
  });
});

declare global {
  interface ImportMeta {
    /** Vite's glob import, which Vitest runs the specs through: here, each matching file's text by its path. */
    glob<T>(pattern: string, options: { query: '?raw'; import: 'default'; eager: true }): Record<string, T>;
  }
}

describe('entries', () => {
  /**
   * The package's sources, each one's text by its path under src, read through Vite's glob import:
   * core is type-checked without Node's types (`types: []`), so that no Node API slips into its
   * sources, and its specs go without them too.
   */
  const SOURCES = new Map(
    Object.entries(import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true })).map(
      ([path, text]) => [path.replace(/^\.\.\/src\//, ''), text],
    ),
  );
  /**
   * The sources a module loads up front, as tsc writes them (one module per file): itself and its
   * static imports, in turn. Type imports are erased, and may stay.
   */
  const loadsUpFront = (entry: string): Set<string> => {
    const statics =
      /(?:^|[\s;])(?:import|export)(\s+type)?\s[^'";]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|(?:^|[\s;])import\s*['"](\.{1,2}\/[^'"]+)['"]/g;
    const files = new Set<string>();
    const visit = (file: string) => {
      if (files.has(file)) {
        return;
      }
      files.add(file);
      const text = SOURCES.get(file);
      if (text === undefined) {
        throw new Error(`no source ${file}`);
      }
      for (const [, type, from, bare] of text.matchAll(statics)) {
        const specifier = from ?? bare ?? '';
        if (!type) {
          // Relative to the importing file, as a URL resolves it, with `.js` written for `.ts`.
          visit(new URL(specifier.replace(/\.js$/, '.ts'), `file:///src/${file}`).pathname.replace(/^\/src\//, ''));
        }
      }
    };
    visit(entry);

    return files;
  };

  it("is imported by no module the main entry loads, even for a helper, so it is never in an app's first load", () => {
    expect(loadsUpFront('index.ts').has('dates.ts')).toBe(true);
    expect([...loadsUpFront('index.ts')].filter((file) => file === 'date-query.ts')).toEqual([]);
    // It reads the day math from the main entry's dates.ts, never the other way round.
    expect(loadsUpFront('date-query.ts').has('dates.ts')).toBe(true);
  });

  it('reads typed days in an entry of its own, and the main entry only draws and checks them', async () => {
    const main: Record<string, unknown> = await import('../src/index.js');
    const query: Record<string, unknown> = await import('../src/date-query.js');

    expect(main['parseDateQuery']).toBeUndefined();
    expect(typeof query['parseDateQuery']).toBe('function');
    expect(Object.keys(query)).toEqual(['parseDateQuery']);
    for (const name of ['formatDateLabel', 'dateChipLabel', 'isOverdue', 'isIsoDate']) {
      expect(typeof main[name]).toBe('function');
    }
  });
});
