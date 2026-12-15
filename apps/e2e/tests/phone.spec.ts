import { documentEditor, expect, test } from './support';

test.beforeEach(async ({ page, phone }) => {
  test.skip(!phone, 'how the editor works on a phone');
  await page.goto('./');
});

test('the toolbar docks on the keyboard, and Hide keyboard puts both away', async ({ page, press }) => {
  const editor = documentEditor(page);
  const dock = page.getByRole('button', { name: 'Hide keyboard' });
  await expect(dock).toBeHidden();
  await press(editor.locator('p').first());
  await expect(editor).toBeFocused();
  await expect(dock).toBeVisible();
  // With no keyboard drawn, the toolbar sits at the bottom of the screen.
  const box = await page.locator('.zre-dock--keyboard').boundingBox();
  const screen = page.viewportSize();
  expect(box && screen && Math.round(box.y + box.height)).toBe(screen?.height);
  await press(dock);
  await expect(editor).not.toBeFocused();
  await expect(dock).toBeHidden();
});

test('ticking a to-do leaves the keyboard down', async ({ page, press, browserName }) => {
  const editor = documentEditor(page);
  const todo = editor.getByRole('checkbox', { name: 'One still to do' });
  await expect(todo).not.toBeChecked();
  // The box drawn over the input, its label, is what a finger presses.
  await press(todo.locator('xpath=..'));
  await expect(todo).toBeChecked();
  await expect(page.getByTestId('read-view').getByRole('checkbox', { name: 'One still to do' })).toBeChecked();
  // Only a real tap tells: WebKit's phone presses with the mouse here (see support.ts).
  if (browserName === 'chromium') {
    await expect(editor).not.toBeFocused();
  }
});

test('the Insert sheet opens over the page and closes back to the editor', async ({ page, press }) => {
  const editor = documentEditor(page);
  await press(editor.locator('p').first());
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  const sheet = page.getByRole('dialog', { name: 'Insert' });
  await expect(sheet).toBeVisible();
  // The whole sheet fits on the screen, its first item ready for a press.
  const box = await sheet.locator('.zre-sheet__panel').boundingBox();
  const screen = page.viewportSize();
  expect(box && screen && box.y >= 0 && Math.round(box.y + box.height) <= screen.height).toBe(true);
  await press(sheet.getByRole('button', { name: 'Close', exact: true }));
  await expect(sheet).toBeHidden();
  await expect(editor).toBeFocused();
});
