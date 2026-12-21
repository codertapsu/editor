import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, type Press, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

/** Opens the find bar from the text: Mod-F with a keyboard, Find in More options on a phone. */
async function openFind(page: Page, phone: boolean, press: Press): Promise<Locator> {
  await press(documentEditor(page).locator('p').first());
  if (phone) {
    await press(page.getByRole('button', { name: 'More options', exact: true }));
    await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Find' }));
  } else {
    await page.keyboard.press('ControlOrMeta+f');
  }
  const bar = page.getByRole('search', { name: 'Find' });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('textbox', { name: 'Find in note' })).toBeFocused();

  return bar;
}

/** Whether `match` is on the screen and clear of the bar: under it above the text, over it on a phone. */
async function inView(page: Page, match: Locator, bar: Locator, phone: boolean): Promise<boolean> {
  const [box, barBox, screen] = [await match.boundingBox(), await bar.boundingBox(), page.viewportSize()];
  if (!box || !barBox || !screen) {
    return false;
  }

  return phone
    ? box.y >= 0 && box.y + box.height <= barBox.y
    : box.y >= barBox.y + barBox.height && box.y + box.height <= screen.height;
}

test('finds as it is typed, shows the match clear of the bar, and closes back to the text at it', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  const bar = await openFind(page, phone, press);
  // In the dock's place: above the text with a mouse, at the bottom of the screen on a phone.
  await expect(page.locator('.zre-dock')).toHaveCount(0);
  const count = bar.locator('.zre-find__count');

  // Accents count only when asked: "viet" finds both of the sample's "Việt".
  await page.keyboard.type('viet');
  await expect(count).toHaveText('1/2');
  await expect(editor.locator('.zre-find-match')).toHaveText(['Việt', 'Việt']);
  // A screen reader is told in words, once typing pauses.
  await expect(bar.getByRole('status')).toHaveText('1 of 2');
  await press(bar.getByRole('button', { name: 'Match accents' }));
  await expect(count).toHaveText('No results');
  await press(bar.getByRole('button', { name: 'Match accents' }));

  // The sample's last paragraph, far below: scrolled to as it is found.
  await bar.getByRole('textbox', { name: 'Find in note' }).fill('Telex');
  await expect(count).toHaveText('1/1');
  const current = editor.locator('.zre-find-match--current');
  await expect(current).toHaveText('Telex');
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);

  if (phone) {
    await press(bar.getByRole('button', { name: 'Close' }));
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(bar).toHaveCount(0);
  await expect(editor.locator('.zre-find-match')).toHaveCount(0);
  await expect(editor).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('Telex');
});

test('Enter opens the closed section a match is in, and shows the tab another one is in', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  const section = editor.locator('div[data-type="details"]', { hasText: 'A section that folds' });
  const toggle = section.locator('button.zre-details__toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const bar = await openFind(page, phone, press);
  const field = bar.getByRole('textbox', { name: 'Find in note' });

  // Found, but left closed until it is gone to.
  await page.keyboard.type('until it is');
  await expect(bar.locator('.zre-find__count')).toHaveText('1/1');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const current = editor.locator('.zre-find-match--current');
  await expect(current).toHaveText('until it is');
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);
  await expect(field).toBeFocused();

  // In the tab not shown: Enter shows it.
  await field.fill('pnpm add');
  await expect(bar.locator('.zre-find__count')).toHaveText('1/1');
  await page.keyboard.press('Enter');
  await expect(current).toHaveText('pnpm add');
  await expect(current).toBeVisible();
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);
});

test('Replace all changes every match in one step, which the notice’s Undo takes back', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  const bar = await openFind(page, phone, press);
  const count = bar.locator('.zre-find__count');
  await page.keyboard.type('Telex');
  await expect(count).toHaveText('1/1');

  const current = editor.locator('.zre-find-match--current');
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);

  // The replace row makes the bar taller: what Replace would change stays clear of it.
  await press(bar.getByRole('button', { name: 'Replace', exact: true }));
  const replacement = bar.getByRole('textbox', { name: 'Replace with' });
  await expect(replacement).toBeFocused();
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);
  await page.keyboard.type('VIQR');
  await press(bar.getByRole('button', { name: 'Replace all' }));
  await expect(editor).toContainText('bằng VIQR và VNI');
  await expect(page.locator('.zre__notice')).toHaveText('Replaced 1');
  await expect(count).toHaveText('No results');

  // On a phone, the notice's Undo sits by the thumb, above the bar.
  const undo = page.locator(phone ? '.zre-undo-bar .zre-undo' : '.zre__notices .zre-undo');
  if (phone) {
    const [undoBox, barBox] = [await page.locator('.zre-undo-bar').boundingBox(), await bar.boundingBox()];
    expect(undoBox && barBox && undoBox.y + undoBox.height <= barBox.y + 0.5).toBe(true);
  }
  await press(undo);
  await expect(editor).toContainText('bằng Telex và VNI');
  await expect(count).toHaveText('1/1');

  // Replace again hides the row, its field with it: the find field takes focus, not the page.
  await press(replacement);
  await expect(replacement).toBeFocused();
  await press(bar.getByRole('button', { name: 'Replace', exact: true, expanded: true }));
  await expect(replacement).toHaveCount(0);
  await expect(bar.getByRole('textbox', { name: 'Find in note' })).toBeFocused();
});
