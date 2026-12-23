import { parseDateQuery } from '@codertapsu/editor-core/date-query';

import { quickDays } from './quick-days.js';

describe('the days the date sheet offers at once', () => {
  /** What "@" reads first for these words: the day the sheet's entry of that name has to be. */
  const read = (words: string, now: Date) => parseDateQuery(words, { locale: 'vi', now })[0]?.iso;

  it('are the days "@" reads for the same words, on every day of a week that ends a year', () => {
    for (let day = 0; day < 7; day += 1) {
      const now = new Date(2026, 11, 28 + day, 23, 59);
      const words = {
        today: ['hôm nay', 'today'],
        tomorrow: ['ngày mai', 'tomorrow'],
        'next-week': ['tuần sau', 'next week'],
      };
      for (const { name, iso } of quickDays(now)) {
        expect([name, ...words[name].map((each) => read(each, now))]).toEqual([name, iso, iso]);
      }
    }
  });

  it('are three, or two on a Sunday, whose tomorrow is next week’s Monday', () => {
    const names = (now: Date) => quickDays(now).map(({ name, iso }) => `${name} ${iso}`);

    expect(names(new Date(2026, 11, 23, 19))).toEqual([
      'today 2026-12-23',
      'tomorrow 2026-12-24',
      'next-week 2026-12-28',
    ]);
    // On a Monday, the next one.
    expect(names(new Date(2026, 11, 28))).toEqual(['today 2026-12-28', 'tomorrow 2026-12-29', 'next-week 2027-01-04']);
    expect(names(new Date(2026, 11, 27))).toEqual(['today 2026-12-27', 'tomorrow 2026-12-28']);
  });
});
