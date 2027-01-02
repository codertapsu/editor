import type { Locator, Page } from '@playwright/test';

import { boxOf, documentEditor, expect, newLineAfter, test } from './support';

// The playground's host knows what two made-up pages say of themselves (apps/playground/src/host.ts), half a second
// after it is asked. Any other address says nothing, and stays a link.
const NEWS = 'https://example.com/news/spring';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });
const card = (page: Page): Locator => documentEditor(page).locator('.zre-link-card');
const readCard = (page: Page): Locator => page.getByTestId('read-view').locator('a.zdoc-link-card');

/** Pastes `text` at the caret as the system's paste does: plain text, in a paste event. */
const paste = (page: Page, text: string): Promise<void> =>
  documentEditor(page).evaluate((editor, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

test('an address alone on its line shows a card, in the editor and in the read view, and is stored as a link', async ({
  page,
  press,
}) => {
  await newLineAfter(lastHeading(page), press);
  await paste(page, NEWS);
  await expect(card(page)).toHaveAttribute('data-card-title', 'The spring launch, in pictures');
  // The address stays above it, to be edited; the card is drawn under it, with room of its own.
  await expect(card(page)).toHaveText(NEWS);
  const box = await boxOf(card(page));
  expect(box.height).toBeGreaterThan(98 + 14);
  expect(box.width).toBeLessThanOrEqual(480);
  const drawn = await card(page).evaluate((line) => {
    const [title, frame] = [getComputedStyle(line, '::before'), getComputedStyle(line, '::after')];
    return [title.content, frame.content, frame.height];
  });
  expect(drawn[0]).toBe('"The spring launch, in pictures"');
  expect(drawn[1]).toContain('Example News');
  expect(drawn[2]).toBe('98px');
  await expect
    .poll(() => card(page).evaluate((line) => getComputedStyle(line, '::after').backgroundImage))
    .toContain('samples/dawn.svg');
  // Writing goes on where it was, and on the next line.
  await page.keyboard.press('Enter');
  await page.keyboard.type('After it.');
  await expect(card(page)).toHaveText(NEWS);

  // Asked about as the reader comes near it: far below, on a phone.
  // It is drawn anew with each change, the last one a moment ago.
  await expect(async () => {
    await page.getByTestId('read-view').locator('.zdoc-link-alone').scrollIntoViewIfNeeded({ timeout: 1000 });
    await expect(readCard(page)).toContainText('The spring launch, in pictures', { timeout: 2000 });
  }).toPass();
  await expect(readCard(page)).toContainText('Example News');
  await expect(readCard(page)).toHaveAttribute('href', NEWS);
  await expect(readCard(page).locator('img')).toHaveJSProperty('complete', true);
  const read = await boxOf(readCard(page));
  expect(read.width).toBeLessThanOrEqual(480);
  expect(read.height).toBeLessThan(120);
  await expect(page.getByTestId('stored-value')).toContainText(`>${NEWS}</a></p>`);
  await expect(page.getByTestId('stored-value')).not.toContainText('spring launch, in pictures');
});

test('words beside the address make it a link again, and Backspace after a card joins the two lines', async ({
  page,
  press,
}) => {
  await newLineAfter(lastHeading(page), press);
  await paste(page, NEWS);
  await expect(card(page)).toHaveCount(1);
  await page.keyboard.type(' to read');
  await expect(card(page)).toHaveCount(0);
  await expect(readCard(page)).toHaveCount(0);
  for (let letters = ' to read'.length; letters > 0; letters -= 1) {
    await page.keyboard.press('Backspace');
  }
  await expect(card(page)).toHaveCount(1);

  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  // Not Home: on a Mac that scrolls the page.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Backspace');
  await expect(documentEditor(page).locator('p', { hasText: NEWS })).toHaveText(`${NEWS}x`);
  await expect(card(page)).toHaveCount(0);
});

test('a page that says nothing, and an address in a list, stay links', async ({ page, press }) => {
  await newLineAfter(lastHeading(page), press);
  await paste(page, 'https://example.com/nothing');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- ');
  await paste(page, NEWS);
  await expect(documentEditor(page).locator('li a', { hasText: NEWS })).toHaveCount(1);
  // As long as one that says something would take.
  await page.waitForTimeout(2500);
  await expect(card(page)).toHaveCount(0);
  await expect(readCard(page)).toHaveCount(0);
  await expect(page.getByTestId('read-view').getByRole('link', { name: 'https://example.com/nothing' })).toBeVisible();
});
