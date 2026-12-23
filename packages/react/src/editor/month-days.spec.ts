import { moveDays, moveMonths, weeksOfMonth } from './month-days.js';

describe("a month's days", () => {
  it('are its weeks from Monday, with nothing where another month’s day would stand', () => {
    const weeks = weeksOfMonth('2026-12-23');

    expect(weeks[0]).toEqual([
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(weeks.at(-1)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
  });

  it.each([
    // From a Monday to a Sunday.
    ['2027-02-10', 4, 28],
    ['2028-02-29', 5, 29],
    // From a Sunday on.
    ['2027-08-31', 6, 31],
  ])('of %s take %i weeks, and each of the %i is there once, in order', (iso, weeks, count) => {
    const all = weeksOfMonth(iso);

    expect(all).toHaveLength(weeks);
    expect(all.every((week) => week.length === 7)).toBe(true);
    expect(all.flat().filter(Boolean)).toEqual(
      Array.from({ length: count }, (_, day) => `${iso.slice(0, 8)}${String(day + 1).padStart(2, '0')}`),
    );
  });
});

describe('moving from a day', () => {
  it('goes over the ends of months and years, and a leap day', () => {
    expect(moveDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(moveDays('2027-01-03', -7)).toBe('2026-12-27');
    expect(moveDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(moveDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('by months keeps the day, or takes the last one of a shorter month', () => {
    expect(moveMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(moveMonths('2027-01-15', -1)).toBe('2026-12-15');
    expect(moveMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(moveMonths('2027-03-31', -1)).toBe('2027-02-28');
    expect(moveMonths('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('stays where the next one is no day a chip can store', () => {
    expect(moveDays('9999-12-31', 1)).toBe('9999-12-31');
    expect(moveMonths('9999-06-15', 12)).toBe('9999-06-15');
    expect(moveDays('0000-01-01', -1)).toBe('0000-01-01');
  });
});
