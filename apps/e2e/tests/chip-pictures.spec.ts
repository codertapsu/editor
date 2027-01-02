import type { CDPSession, Locator, Page } from '@playwright/test';

import { boxOf, documentEditor, expect, newLineAfter, type Press, test } from './support';

// The playground's host knows a picture of one made-up drawing (apps/playground/src/host.ts), 400 ms after it is asked.
const NAME = 'Sơ đồ bàn tối nay';

const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });
const chip = (page: Page): Locator => documentEditor(page).locator('[data-mention-id="502"]');
const line = (page: Page): Locator =>
  documentEditor(page).locator('p', { has: page.locator('[data-mention-id="502"]') });
const picture = (page: Page): Locator => documentEditor(page).locator('.zre-chip__picture');
const readPicture = (page: Page): Locator => page.getByTestId('read-view').locator('.zdoc-mention__picture');
const loaded = (image: Locator): Promise<boolean> =>
  image.evaluate((each: HTMLImageElement) => each.complete && each.naturalWidth > 0);
/** The editor's is no `<img>`, which a phone's keyboard would count as a letter: its address, once it has loaded. */
const drawn = (page: Page): Promise<string> => picture(page).evaluate((each) => getComputedStyle(each).backgroundImage);

/** Picks the drawing from the list "[[" opens, on a new line of its own: a blank follows it. */
async function pickDrawing(page: Page, press: Press): Promise<void> {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('[[ban toi');
  const found = page.getByRole('listbox', { name: 'Link something' });
  await press(found.getByRole('option', { name: new RegExp(NAME) }));
  await expect(found).toBeHidden();
}

test('a drawing alone on its line shows its picture under it, in the editor and in the read view, and is stored as a chip', async ({
  page,
  press,
}) => {
  await page.goto('./');
  await pickDrawing(page, press);
  await expect(picture(page)).toBeVisible();
  await expect.poll(() => drawn(page)).toContain('samples/table-plan.svg');

  // The line is as high as any, the caret in it too, and the picture under it, in room of its own.
  const [name, image, whole, column] = await Promise.all([
    chip(page).evaluate((each) => each.getBoundingClientRect().toJSON() as DOMRect),
    picture(page).evaluate((each) => each.getBoundingClientRect().toJSON() as DOMRect),
    line(page).evaluate((each) => each.getBoundingClientRect().toJSON() as DOMRect),
    documentEditor(page).evaluate((each) => each.clientWidth),
  ]);
  expect(name.height).toBeLessThan(32);
  expect(image.top).toBeGreaterThanOrEqual(name.bottom);
  expect(image.top - name.bottom).toBeLessThan(12);
  expect(Math.abs(whole.bottom - image.bottom)).toBeLessThan(1);
  expect(Math.abs(image.width / image.height - 16 / 9)).toBeLessThan(0.02);
  expect(image.width).toBeLessThanOrEqual(Math.min(480, column));
  expect(image.width).toBeGreaterThan(Math.min(480, column) - 48);
  const caret = await page.evaluate(() => {
    const range = getSelection()!.getRangeAt(0).cloneRange();
    // WebKit has no place for a caret between two nodes: then it is at the end of the one before it.
    if (range.getClientRects().length === 0) {
      range.setStart(range.startContainer, range.startOffset - 1);
    }
    return range.getBoundingClientRect().toJSON() as DOMRect;
  });
  expect(caret.top).toBeGreaterThanOrEqual(whole.top - 1);
  expect(caret.bottom).toBeLessThanOrEqual(name.bottom + 4);

  // Writing goes on on the next line, under the picture.
  await page.keyboard.press('Enter');
  await page.keyboard.type('After it.');
  const after = await boxOf(documentEditor(page).locator('p', { hasText: 'After it.' }));
  const above = await boxOf(picture(page));
  expect(after.y).toBeGreaterThanOrEqual(above.y + above.height);

  // The read view is drawn anew with each change: at rest once the last one is stored.
  await expect(page.getByTestId('stored-value')).toContainText('After it.');
  await expect(async () => {
    await page.getByTestId('read-view').locator('.zdoc-ref-502').scrollIntoViewIfNeeded({ timeout: 1000 });
    await expect(readPicture(page)).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect.poll(() => loaded(readPicture(page))).toBe(true);
  const read = await boxOf(readPicture(page));
  expect(Math.abs(read.width / read.height - 16 / 9)).toBeLessThan(0.02);
  // A press on it is one on the chip's link.
  await press(readPicture(page));
  await expect(page.locator('#pg-notice')).toHaveText(`An app would open the drawing “${NAME}” here.`);

  await expect(page.getByTestId('stored-value')).toContainText(`data-mention-type="drawing"`);
  await expect(page.getByTestId('stored-value')).not.toContainText('table-plan');
});

test('a press on the picture brings up its row, whose Open opens it, and Remove takes both', async ({
  browserName,
  page,
  phone,
  press,
}) => {
  await page.goto('./');
  await pickDrawing(page, press);
  await page.keyboard.press('Enter');
  await page.keyboard.type('After it.');
  await expect(picture(page)).toBeVisible();
  await press(picture(page));
  const row = page.locator('.zre-dock__row');
  await press(row.getByRole('button', { name: 'Open', exact: true }));
  await expect(page.locator('#pg-notice')).toHaveText(`An app would open the drawing “${NAME}” here.`);
  if (phone && browserName !== 'webkit') {
    // As a tap on the chip: the keyboard, down by then, is not asked for. By a finger's touch, which WebKit's phone
    // here has none of (`press`); an iPhone's does the same.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await press(picture(page));
    await expect(documentEditor(page)).toHaveAttribute('inputmode', 'none');
  }
  await press(picture(page));
  await press(row.getByRole('button', { name: 'Remove', exact: true }));
  await expect(chip(page)).toHaveCount(0);
  await expect(picture(page)).toHaveCount(0);
});

/** What a Telex keyboard shows as each word is typed, letter by letter; the last is the word. */
const TELEX = [
  ['đ', 'đã'],
  ['x', 'xe', 'xê', 'xêp', 'xếp'],
] as const;

test('Vietnamese composed right after it comes out whole, and the picture makes way for it', async ({
  browserName,
  page,
  press,
}) => {
  test.skip(browserName !== 'chromium', 'compositions are sent through the Chrome DevTools Protocol');
  await page.goto('./');
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await pickDrawing(page, press);
  await expect(picture(page)).toBeVisible();

  const [first, second] = TELEX;
  for (const text of first) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    // From its first letter on it is a chip in a sentence, the word still being composed.
    await expect(picture(page)).toBeHidden();
  }
  await cdp.send('Input.insertText', { text: 'đã' });
  await cdp.send('Input.insertText', { text: ' ' });
  for (const text of second) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }
  await cdp.send('Input.insertText', { text: 'xếp' });
  await expect(line(page)).toHaveText(`${NAME} đã xếp`);
  await expect(page.getByTestId('stored-value')).toContainText('</span> đã xếp</p>');

  // The words gone again, it is back; and Backspace beside it takes the blank, then the chip, as beside any chip.
  for (let letters = ' đã xếp'.length - 1; letters > 0; letters -= 1) {
    await page.keyboard.press('Backspace');
  }
  await expect(line(page)).toHaveText(new RegExp(`^${NAME}\\s$`));
  await expect(picture(page)).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(picture(page)).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(chip(page)).toHaveCount(0);
  await expect(picture(page)).toHaveCount(0);
  await page.keyboard.type('Gone');
  await expect(documentEditor(page).locator('p', { hasText: /^Gone$/ })).toHaveCount(1);
});

test('one that does not load leaves the name, on a line as high as any', async ({ page, press }) => {
  let asked = 0;
  await page.route('**/samples/table-plan.svg', (route) => {
    asked += 1;
    return route.abort();
  });
  await page.goto('./');
  await pickDrawing(page, press);
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(picture(page)).toBeHidden();
  await expect(chip(page)).toHaveText(NAME);
  expect((await boxOf(line(page))).height).toBeLessThan(40);
  await expect(readPicture(page)).toHaveCount(0);
});

test('it is on paper too', async ({ page, press }) => {
  await page.addInitScript(() => {
    const printed = { times: 0 };
    Object.assign(window, { printed });
    window.print = () => {
      printed.times += 1;
    };
  });
  await page.goto('./');
  await pickDrawing(page, press);
  await expect(picture(page)).toBeVisible();
  await press(page.getByRole('button', { name: 'More options', exact: true }));
  await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Print or save as PDF' }));
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { printed: { times: number } }).printed.times))
    .toBe(1);

  await page.emulateMedia({ media: 'print' });
  const paper = page.locator('.zdoc-print .zdoc-mention__picture');
  await expect(paper).toBeVisible();
  expect(await loaded(paper)).toBe(true);
  const [image, name] = [await boxOf(paper), await boxOf(page.locator('.zdoc-print .zdoc-ref-502'))];
  expect(image.y).toBeGreaterThanOrEqual(name.y + name.height);
  expect(image.height).toBeGreaterThan(100);
});
