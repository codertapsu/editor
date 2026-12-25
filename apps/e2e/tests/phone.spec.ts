import { documentEditor, edges, expect, putKeyboard, test } from './support';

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

test('a sheet over the keyboard stands on it, and stays below the status bar', async ({ page, press }) => {
  const keyboard = 300;
  const screen = page.viewportSize()?.height ?? 0;

  await press(documentEditor(page).locator('pre').first());
  await press(page.getByRole('button', { name: 'Code block options' }));
  await press(page.getByRole('button', { name: /^Language:/ }));
  const panel = page.getByRole('dialog', { name: 'Code language' }).locator('.zre-sheet__panel');
  await expect(panel).toBeVisible();
  await putKeyboard(page, keyboard);

  // Its list is longer than the screen, so the panel takes all there is, less a margin of 16px.
  await expect.poll(() => edges(panel)).toEqual([16, screen - keyboard]);
  // The app's page is drawn under a status bar.
  await page.addStyleTag({ content: ':root { --ze-safe-area-top: 59px; }' });
  await expect.poll(() => edges(panel)).toEqual([59 + 16, screen - keyboard]);
});

test('a sheet over the whole screen ends at the keyboard, and its header stays', async ({ page, press }) => {
  const screen = page.viewportSize()?.height ?? 0;
  await press(documentEditor(page).locator('p').first());
  await press(page.getByRole('button', { name: 'More options', exact: true }));
  await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Version history' }));
  const history = page.getByRole('dialog', { name: 'Version history' });
  await press(history.getByRole('button', { name: 'Save this version' }));
  await expect(history.getByRole('textbox', { name: 'Name (optional)' })).toBeFocused();
  await expect.poll(() => edges(history.locator('.zre-sheet__panel'))).toEqual([0, screen]);

  await putKeyboard(page, 300);
  await expect.poll(() => edges(history.locator('.zre-sheet__panel'))).toEqual([0, screen - 300]);
  await putKeyboard(page, 0);
  await expect.poll(() => edges(history.locator('.zre-sheet__panel'))).toEqual([0, screen]);
});
