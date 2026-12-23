import type { Locator, Page } from '@playwright/test';

import { type Press, documentEditor, expect, newLineAfter, test } from './support';

// An iPhone has no showPicker() for a date: it does nothing there, and throws nothing
// (webkit.org/b/261703). The WebKit here is a Mac's or Linux's, which may have it, so it is
// silenced: no test may need it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    HTMLInputElement.prototype.showPicker = () => undefined;
  });
  await page.goto('./');
});

const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });
const DAY = '[data-type="mention"][data-mention-type="date"]';
const day = (page: Page): Locator => documentEditor(page).locator(DAY);
/** The editor's paragraph the day is in. */
const lineWithDay = (page: Page): Locator => documentEditor(page).locator('p', { has: page.locator(DAY) });
const dateSheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Date' });
const field = (page: Page): Locator => dateSheet(page).getByLabel('Another day');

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

test('any other day goes in with its button, not as the field reports it', async ({ page, press }) => {
  await openDates(page, press);
  const today = await fromToday(page, 0);
  await expect(field(page)).toHaveValue(today);
  // An iPhone's calendar writes today into an empty field as it opens, then each day touched, and
  // reports each as a change. Past the element's own `value`, which React watches, as a browser does.
  await field(page).evaluate((input: HTMLInputElement, iso) => {
    const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    input.addEventListener('focus', () => {
      write?.call(input, iso);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }, today);
  await press(field(page));
  await field(page).fill('2030-03-14');
  await field(page).fill('2030-03-15');
  await expect(dateSheet(page)).toBeVisible();
  await expect(day(page)).toHaveCount(0);

  await press(dateSheet(page).getByRole('button', { name: 'Insert', exact: true }));
  await expect(dateSheet(page)).toHaveCount(0);
  await expect(day(page)).toHaveAttribute('data-mention-id', '2030-03-15');
  await expect(day(page)).toHaveAttribute('data-mention-name', 'Fri 15 Mar 2030');
  await expect(page.getByTestId('read-view').locator('.zdoc-mention--date')).toHaveText('Fri 15 Mar 2030');
});

test('a press outside leaves the field in use first, its day kept, and only the next closes the sheet', async ({
  page,
  press,
  phone,
}) => {
  await openDates(page, press);
  await field(page).fill('2030-03-15');
  await expect(field(page)).toBeFocused();
  await pressOutside(page, phone);
  await expect(field(page)).not.toBeFocused();
  await expect(dateSheet(page)).toBeVisible();
  await expect(field(page)).toHaveValue('2030-03-15');

  await pressOutside(page, phone);
  await expect(dateSheet(page)).toHaveCount(0);
  await expect(day(page)).toHaveCount(0);
  await expect(documentEditor(page)).toBeFocused();
  await page.keyboard.type(' soon');
  await expect(documentEditor(page).locator('p', { hasText: 'Due:' })).toHaveText('Due: soon');
});

test("Change on a day's chip opens the same sheet, on that day", async ({ page, press }) => {
  await openDates(page, press);
  await field(page).fill('2030-03-15');
  await press(dateSheet(page).getByRole('button', { name: 'Insert', exact: true }));
  const change = page.locator('.zre-dock__row').getByRole('button', { name: 'Change', exact: true });

  await press(day(page));
  await press(change);
  await expect(field(page)).toHaveValue('2030-03-15');
  await press(dateSheet(page).getByRole('button', { name: 'Close', exact: true }));
  await expect(day(page)).toHaveAttribute('data-mention-id', '2030-03-15');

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

test('its controls fit a narrow phone, each big enough for a finger, light and dark', async ({
  page,
  press,
  phone,
}) => {
  test.skip(!phone, 'a phone');
  await page.setViewportSize({ width: 360, height: 640 });
  await openDates(page, press);
  const controls = dateSheet(page).locator('button, input');
  const boxes = await controls.evaluateAll((all) =>
    all.map((each) => {
      const { left, right, top, bottom } = each.getBoundingClientRect();
      return { left, right, top, bottom, height: bottom - top };
    }),
  );
  expect(boxes.length).toBeGreaterThanOrEqual(5);
  for (const box of boxes) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.left >= 0 && box.right <= 360 && box.top >= 0 && box.bottom <= 640).toBe(true);
  }
  // The field and its button share a line, and do not overlap.
  const [input, insert] = boxes.slice(-2);
  expect(input && insert && input.right <= insert.left && input.top === insert.top).toBe(true);

  // The browser draws the field's icon and calendar by color-scheme: dark in a dark theme, also on a page that says
  // so in data-theme alone.
  await page.addStyleTag({ content: ':root, :root[data-theme] { color-scheme: normal; }' });
  const scheme = () => field(page).evaluate((each) => getComputedStyle(each).colorScheme);
  await page.evaluate(() => (document.documentElement.dataset['theme'] = 'dark'));
  expect(await scheme()).toBe('dark');
  await page.evaluate(() => (document.documentElement.dataset['theme'] = 'light'));
  expect(await scheme()).toBe('normal');
});
