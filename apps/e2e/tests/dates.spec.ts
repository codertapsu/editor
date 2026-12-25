import type { Locator, Page } from '@playwright/test';

import { type Press, documentEditor, expect, newLineAfter, test } from './support';

/** The page's clock goes on from here: a few presses of Next month away from the days of 2030 below. */
const NOW = '2029-11-20T09:00:00';

test.beforeEach(async ({ page }) => {
  await page.addInitScript((from) => {
    const ahead = new Date(from).getTime() - Date.now();
    const RealDate = Date;
    window.Date = class extends RealDate {
      constructor(...parts: []) {
        super(...((parts.length > 0 ? parts : [RealDate.now() + ahead]) as []));
      }
      static override now(): number {
        return RealDate.now() + ahead;
      }
    } as DateConstructor;
  }, NOW);
  await page.goto('./');
});

const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });
const DAY = '[data-type="mention"][data-mention-type="date"]';
const day = (page: Page): Locator => documentEditor(page).locator(DAY);
/** The editor's paragraph the day is in. */
const lineWithDay = (page: Page): Locator => documentEditor(page).locator('p', { has: page.locator(DAY) });
const dateSheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Date' });
const calendar = (page: Page): Locator => dateSheet(page).getByRole('group', { name: 'Another day' });
/** A day of the month the calendar shows, by its whole name. */
const calendarDay = (page: Page, name: string): Locator => calendar(page).getByRole('button', { name, exact: true });
/** The day of the calendar that has the focus, `YYYY-MM-DD`. */
const focusedDay = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['day']);
/** The calendar turned to a month: "March 2030". */
async function turnTo(page: Page, press: Press, name: string): Promise<void> {
  const shown = calendar(page).getByText(/^[A-Z][a-z]+ \d{4}$/);
  for (let turns = 0; turns < 60 && (await shown.textContent()) !== name; turns += 1) {
    await press(calendar(page).getByRole('button', { name: 'Next month' }));
  }
  await expect(shown).toHaveText(name);
}

/** The day `days` from today, as the page's clock has it, `YYYY-MM-DD`. */
const fromToday = (page: Page, days: number): Promise<string> =>
  page.evaluate((after) => {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + after);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, '0'))
      .join('-');
  }, days);

/** A new line with "Due:" on it, then "Date" from "+". */
async function openDates(page: Page, press: Press): Promise<void> {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Due:');
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  await press(
    page.getByRole('dialog', { name: 'Insert' }).getByRole('button', { name: 'Date Picks a day from the calendar' }),
  );
  await expect(dateSheet(page)).toBeVisible();
}

/** A press beside the sheet, on what is behind it. */
const pressOutside = (page: Page, phone: boolean): Promise<void> =>
  phone ? page.touchscreen.tap(20, 60) : page.mouse.click(20, 60);

test('"Date" in "+" offers days at once, and a press puts one in', async ({ page, press }) => {
  await openDates(page, press);
  const tomorrow = await fromToday(page, 1);
  await press(dateSheet(page).getByRole('button', { name: /^Tomorrow / }));

  await expect(dateSheet(page)).toHaveCount(0);
  await expect(day(page)).toHaveText('Tomorrow');
  await expect(day(page)).toHaveAttribute('data-mention-id', tomorrow);
  await expect(lineWithDay(page)).toHaveText('Due: Tomorrow');
  await expect(documentEditor(page)).toBeFocused();
});

test('any other day goes in from the calendar with one press', async ({ page, press }) => {
  await openDates(page, press);
  await expect(calendar(page).locator('[aria-current="date"]')).toHaveAttribute('data-day', await fromToday(page, 0));
  await turnTo(page, press, 'March 2030');
  await expect(day(page)).toHaveCount(0);

  await press(calendarDay(page, 'Friday, 15 March 2030'));
  await expect(dateSheet(page)).toHaveCount(0);
  await expect(day(page)).toHaveAttribute('data-mention-id', '2030-03-15');
  await expect(day(page)).toHaveAttribute('data-mention-name', 'Fri 15 Mar 2030');
  await expect(page.getByTestId('read-view').locator('.zdoc-mention--date')).toHaveText('Fri 15 Mar 2030');
  await expect(documentEditor(page)).toBeFocused();
});

test('the press that chooses a day reaches nothing under the sheet', async ({ page, press }) => {
  await openDates(page, press);
  await page.evaluate(() => {
    const beside: string[] = [];
    Object.assign(window, { beside });
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
      addEventListener(
        type,
        ({ target }) => {
          if (!(target as Element).closest('.zre-sheet')) {
            beside.push(`${type} on ${(target as Element).className}`);
          }
        },
        true,
      );
    }
  });
  await press(calendar(page).locator(`[data-day="${await fromToday(page, 0)}"]`));
  await expect(dateSheet(page)).toHaveCount(0);
  await expect(day(page)).toHaveText('Today');
  // As long as a browser may take to send a click after a touch.
  await page.waitForTimeout(400);

  expect(await page.evaluate(() => (window as unknown as { beside: string[] }).beside)).toEqual([]);
});

test('a press outside closes it with nothing put in, and typing goes on', async ({ page, press, phone }) => {
  await openDates(page, press);
  await pressOutside(page, phone);
  await expect(dateSheet(page)).toHaveCount(0);
  await expect(day(page)).toHaveCount(0);
  await expect(documentEditor(page)).toBeFocused();
  await page.keyboard.type(' soon');
  await expect(documentEditor(page).locator('p', { hasText: 'Due:' })).toHaveText('Due: soon');
});

test("Change on a day's chip opens the same sheet, on that day", async ({ page, press }) => {
  await openDates(page, press);
  await turnTo(page, press, 'January 2030');
  await press(calendarDay(page, 'Thursday, 31 January 2030'));
  const change = page.locator('.zre-dock__row').getByRole('button', { name: 'Change', exact: true });

  await press(day(page));
  await press(change);
  await expect(calendar(page).getByText('January 2030', { exact: true })).toBeVisible();
  await expect(calendar(page).locator('[aria-selected="true"] [data-day]')).toHaveAttribute('data-day', '2030-01-31');
  await press(dateSheet(page).getByRole('button', { name: 'Close', exact: true }));
  await expect(day(page)).toHaveAttribute('data-mention-id', '2030-01-31');

  await press(day(page));
  await press(change);
  await press(dateSheet(page).getByRole('button', { name: /^Today / }));
  await expect(day(page)).toHaveText('Today');
  await expect(day(page)).toHaveCount(1);
});

test('"/date" opens it too, and the day takes the place of what was typed', async ({ page, press, phone }) => {
  test.skip(phone, 'the "/" menu is for the mouse and keyboard');
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Due: /date');
  await press(page.getByRole('listbox', { name: 'Blocks' }).getByRole('option', { name: /^Date/ }));
  // The keyboard alone: the first day has the focus, and Enter chooses it.
  await expect(dateSheet(page).getByRole('button', { name: /^Today / })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(lineWithDay(page)).toHaveText('Due: Today');
});

test('the calendar works with the keyboard alone', async ({ page, press, phone }) => {
  test.skip(phone, 'a keyboard');
  await openDates(page, press);
  // One stop for Tab, the last in the sheet, so the first one back from Close.
  await dateSheet(page).getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(await focusedDay(page)).toBe(await fromToday(page, 0));
  await page.keyboard.press('ArrowDown');
  expect(await focusedDay(page)).toBe(await fromToday(page, 7));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+PageDown');
  await page.keyboard.press('Shift+PageUp');
  await page.keyboard.press('ArrowLeft');
  const chosen = (await focusedDay(page)) ?? '';
  await page.keyboard.press('Enter');

  await expect(dateSheet(page)).toHaveCount(0);
  await expect(day(page)).toHaveAttribute('data-mention-id', chosen);
});

test('it fits a narrow phone whole, each day big enough for a finger, and no month moves it', async ({
  page,
  press,
  phone,
}) => {
  test.skip(!phone, 'a phone');
  await page.setViewportSize({ width: 360, height: 640 });
  await openDates(page, press);
  const weeks = new Set<number>();
  const tops = new Set<number>();
  // Two years of months: some of five weeks, some of six, and a February of four or five.
  for (let turn = 0; turn < 24; turn += 1) {
    const seen = await dateSheet(page).evaluate((sheet) => {
      const panel = sheet.querySelector('.zre-sheet__panel') as HTMLElement;
      const boxes = [...sheet.querySelectorAll('button')].map((each) => each.getBoundingClientRect());

      return {
        weeks: sheet.querySelectorAll('tbody tr').length,
        top: panel.getBoundingClientRect().top,
        scrolls: panel.scrollHeight > panel.clientHeight || panel.scrollWidth > panel.clientWidth,
        smallest: Math.min(...boxes.map(({ width, height }) => Math.min(width, height))),
        inside: boxes.every(
          ({ left, right, top, bottom }) => left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight,
        ),
      };
    });
    expect(seen).toMatchObject({ scrolls: false, inside: true });
    expect(seen.smallest).toBeGreaterThanOrEqual(44);
    weeks.add(seen.weeks);
    tops.add(seen.top);
    await press(calendar(page).getByRole('button', { name: 'Next month' }));
  }
  expect(weeks.size).toBeGreaterThan(1);
  expect(tops.size).toBe(1);
});
