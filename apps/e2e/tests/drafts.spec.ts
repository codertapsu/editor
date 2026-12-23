import type { Locator, Page } from '@playwright/test';

import { expect, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./comment.html');
});

/**
 * The notice's button where this device shows it. On a phone that is the bar at the bottom of the
 * screen, by the thumb; a screen reader hears the row under the editor instead, which is out of sight
 * there.
 */
const noticeButton = (page: Page, phone: boolean, name: string): Locator =>
  phone
    ? page.locator('.zre-undo-bar').getByText(name, { exact: true })
    : page.getByTestId('composer').getByRole('button', { name, exact: true });

test('a comment box keeps what is typed until it is sent, across reloads', async ({ page, press }) => {
  const composer = page.getByTestId('composer');
  const box = composer.getByRole('textbox', { name: 'Comment' });
  const notice = composer.locator('.zre__notice');

  await press(box);
  await page.keyboard.type('Chưa gửi');
  // Leaving the page saves it at once, without waiting for the typing to pause.
  await page.reload();

  await expect(box).toHaveText('Chưa gửi');
  await expect(notice).toHaveText('Draft restored.');

  await press(composer.getByRole('button', { name: 'Send' }));
  await expect(composer.getByRole('list', { name: 'Sent comments' })).toHaveText('Chưa gửi');
  await expect(box).toHaveText('');
  // Sent, the draft is let go of, and what its notice said with it.
  await expect(notice).toHaveText('');

  await page.reload();
  await expect(box).toHaveText('');
  await expect(notice).toHaveText('');
});

test('a draft that came back can be discarded', async ({ page, press, phone }) => {
  const composer = page.getByTestId('composer');
  const box = composer.getByRole('textbox', { name: 'Comment' });
  const notice = composer.locator('.zre__notice');

  await press(box);
  await page.keyboard.type('Bản nháp');
  await page.reload();
  await expect(notice).toHaveText('Draft restored.');

  await press(noticeButton(page, phone, 'Discard'));
  await expect(box).toHaveText('');
  await expect(notice).toHaveText('Draft discarded.');

  await page.reload();
  await expect(box).toHaveText('');
  await expect(notice).toHaveText('');
});

test('a page closed with no event keeps the word still being composed', async ({ browserName, page, press }) => {
  test.skip(browserName !== 'chromium', 'compositions are sent through the Chrome DevTools Protocol');
  const box = page.getByTestId('composer').getByRole('textbox', { name: 'Comment' });
  await press(box);
  await box.evaluate((element) => {
    element.dataset['composed'] = 'no';
    element.addEventListener('compositionend', () => (element.dataset['composed'] = 'yes'));
  });

  // As Android's keyboards do: a word stays composed while it is typed, with no pause in it.
  const cdp = await page.context().newCDPSession(page);
  const word = 'nghiêng';
  const start = Date.now();
  for (let i = 0; Date.now() - start < 2500; i += 1) {
    const text = word.slice(0, (i % word.length) + 1);
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await page.waitForTimeout(100);
  }
  await expect(box).toHaveAttribute('data-composed', 'no');

  // Another page on the same storage, the first one never told to go: as after a WebView's process ends.
  const returned = await page.context().newPage();
  await returned.goto(page.url());
  await expect(returned.getByTestId('composer').getByRole('textbox', { name: 'Comment' })).toHaveText(/^n/);
  await returned.close();
});
