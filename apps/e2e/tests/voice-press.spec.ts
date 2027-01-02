import type { Page, Response } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, test } from './support';

/** What the browser was handling each time the page asked for the microphone. */
const asked = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { asked: string[] }).asked);

/** Waits until the page has run a file, not only received it: imported again, it is the copy the page has. */
const ran = (page: Page, file: Response): Promise<void> =>
  page.evaluate(`import(${JSON.stringify(file.url())}).then(() => undefined)`);

test.beforeEach(async ({ page }) => {
  // A microphone that is refused, and a recorder where the engine here has none.
  await page.addInitScript(() => {
    const found: string[] = [];
    const getUserMedia = () => {
      found.push(window.event?.type ?? 'nothing');

      return Promise.reject(new DOMException('refused', 'NotAllowedError'));
    };
    Object.assign(window, { asked: found, MediaRecorder: class {} });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  });
  await page.goto('./');
});

// Some web views open the microphone only while they handle a person's press: what comes a moment later is refused.
test('the microphone is asked for inside the press, the first time already, and on Retry', async ({ page, press }) => {
  await caretAtEnd(documentEditor(page).locator('p').first(), press);
  const code = page.waitForResponse(/voice-sheet/);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  await ran(page, await code);
  const menu = page.getByRole('dialog', { name: 'Insert' });
  await press(menu.getByRole('button', { name: /^Voice note/ }));
  const sheet = page.getByRole('dialog', { name: 'Voice note' });
  await expect(sheet.getByRole('status')).toContainText("The microphone isn't allowed");
  expect(await asked(page)).toEqual(['click']);
  await press(sheet.getByRole('button', { name: 'Retry' }));
  await expect.poll(() => asked(page)).toEqual(['click', 'click']);
});

test('and by the keyboard, from "/"', async ({ page, press, phone }) => {
  test.skip(phone, 'the "/" menu is for the mouse and keyboard');
  await caretAtEnd(documentEditor(page).locator('p').first(), press);
  await page.keyboard.press('Enter');
  const code = page.waitForResponse(/voice-sheet/);
  await page.keyboard.type('/voice');
  await ran(page, await code);
  await expect(page.getByRole('listbox', { name: 'Blocks' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Voice note' })).toBeVisible();
  await expect.poll(() => asked(page)).toEqual(['keydown']);
});
