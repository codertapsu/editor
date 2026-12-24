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

test('a block dragged in one copy while the other is written in lands where its line was, in both', async ({
  page,
  press,
  phone,
}) => {
  test.skip(phone, 'dragged with a mouse');
  const an = copyOf(page, 'An');
  const binh = copyOf(page, 'Bình');
  const lines = (copy: typeof an) =>
    copy.evaluate((element) =>
      Array.from(element.children, (child) => {
        const own = child.cloneNode(true) as Element;
        own.querySelectorAll('.collaboration-carets__caret').forEach((caret) => caret.remove());
        return own.textContent;
      }),
    );
  await expect(binh.locator('h1')).toHaveText('A shared note');
  const before = await lines(an);
  // Bình has the keyboard; An takes the title with the mouse, and holds it under the paragraph after it.
  await caretAtEnd(binh.locator('p').first(), press);
  const title = (await an.locator('h1').boundingBox())!;
  const handle = page.locator('.zre-block-handle');
  await expect(async () => {
    await page.mouse.move(title.x + 30 + Math.random() * 4, title.y + 10);
    await expect(handle).toBeVisible({ timeout: 300 });
  }).toPass();
  const grip = (await handle.boundingBox())!;
  await page.mouse.move(grip.x + 10, grip.y + 13);
  await page.mouse.down();
  await page.mouse.move(grip.x + 10, grip.y + 24);
  const first = (await an.locator('p').first().boundingBox())!;
  await page.mouse.move(grip.x + 10, first.y + first.height, { steps: 4 });
  await expect(page.locator('.zre-block-line')).toBeVisible();
  await page.keyboard.type(' Written meanwhile.');
  await expect(an.locator('p').first()).toContainText('Written meanwhile.');
  const grown = (await an.locator('p').first().boundingBox())!;
  await page.mouse.move(grip.x + 12, grown.y + grown.height, { steps: 2 });
  await page.mouse.up();

  const after = [`${before[1]} Written meanwhile.`, before[0], ...before.slice(2)];
  await expect.poll(() => lines(an)).toEqual(after);
  await expect.poll(() => lines(binh)).toEqual(after);

  // An's keyboard is An's at once: the title goes back, and Bình's words stay.
  await page.keyboard.press('ControlOrMeta+z');
  const back = [before[0], after[0], ...before.slice(2)];
  await expect.poll(() => lines(an)).toEqual(back);
  await expect.poll(() => lines(binh)).toEqual(back);
});
