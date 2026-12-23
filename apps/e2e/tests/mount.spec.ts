import { caretAtEnd, expect, selectAllOf, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./mount.html');
});

test('an empty editor says what goes in it whenever it takes edits, one made read-only and opened later too', async ({
  page,
  press,
}) => {
  const notes = page.getByRole('textbox', { name: 'Notes' });
  const readOnly = page.getByRole('checkbox', { name: 'Read-only' });
  /** What the browser draws before the first line. */
  const words = () =>
    notes
      .locator('p')
      .first()
      .evaluate((line) => getComputedStyle(line, '::before').content);
  await caretAtEnd(notes.locator('p').last(), press);
  await selectAllOf(notes);
  // The text, then the heading it started with, which leaves plain empty lines.
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(notes.locator('h2')).toHaveCount(0);
  await expect(notes).toHaveText('');
  await expect.poll(words).toContain('Write');
  const said = await words();

  await readOnly.check();
  await expect.poll(words).toBe('none');
  // Made anew, read-only from the start and still empty, then opened.
  await page.getByRole('button', { name: 'Remove the editor' }).click();
  await page.getByRole('button', { name: 'Put the editor back' }).click();
  await expect(notes).toHaveAttribute('contenteditable', 'false');
  await expect.poll(words).toBe('none');
  await readOnly.uncheck();
  await expect(notes).toHaveAttribute('contenteditable', 'true');
  await expect.poll(words).toBe(said);
});

test('mountEditor: the page counts words, sets read-only, and removes and restores the editor', async ({
  page,
  press,
}) => {
  const notes = page.getByRole('textbox', { name: 'Notes' });
  const words = page.locator('#pg-words');
  await expect(notes.locator('h2')).toHaveText('Notes');
  const before = Number(await words.textContent());
  expect(before).toBeGreaterThan(0);
  await caretAtEnd(notes.locator('p').last(), press);
  await page.keyboard.type(' Two more.');
  await expect(words).toHaveText(String(before + 2));

  await page.getByRole('checkbox', { name: 'Read-only' }).check();
  await expect(notes).toHaveAttribute('contenteditable', 'false');

  await page.getByRole('button', { name: 'Remove the editor' }).click();
  await expect(notes).toHaveCount(0);
  await page.getByRole('button', { name: 'Put the editor back' }).click();
  // The page kept the value, and the editor comes back read-only, as the box says.
  await expect(notes).toContainText('Two more.');
  await expect(notes).toHaveAttribute('contenteditable', 'false');
  await expect(words).toHaveText(String(before + 2));
});
