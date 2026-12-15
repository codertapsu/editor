import type { Page } from '@playwright/test';

import { caretAtEnd, expect, ownText, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./shared.html');
});

const copyOf = (page: Page, name: string) => page.getByRole('textbox', { name: `${name}'s copy` });

test('typing in one copy shows in the other, with a caret named for the writer', async ({ page, press }) => {
  const an = copyOf(page, 'An');
  const binh = copyOf(page, 'Bình');
  await expect(binh.locator('h1')).toHaveText('A shared note');
  await caretAtEnd(an.locator('h1'), press);
  await page.keyboard.type(', by An');
  await expect.poll(() => ownText(binh.locator('h1'))).toBe('A shared note, by An');
  await expect(binh.locator('.collaboration-carets__label')).toHaveText('An');
});

test('edits made apart merge when the copies connect again', async ({ page, press }) => {
  const an = copyOf(page, 'An');
  const binh = copyOf(page, 'Bình');
  const connected = page.getByRole('checkbox', { name: 'Connected' });
  await connected.uncheck();
  await caretAtEnd(an.locator('h1'), press);
  await page.keyboard.type(' (An, offline)');
  await caretAtEnd(binh.locator('p').first(), press);
  await page.keyboard.type(' Bình wrote this offline.');
  await expect(an).toContainText('(An, offline)');
  await expect(binh).toContainText('Bình wrote this offline.');
  await expect(binh).not.toContainText('(An, offline)');
  await expect(an).not.toContainText('Bình wrote this offline.');
  await connected.check();
  await expect.poll(() => ownText(binh.locator('h1'))).toBe('A shared note (An, offline)');
  await expect(an.locator('p').first()).toContainText('Bình wrote this offline.');
});
