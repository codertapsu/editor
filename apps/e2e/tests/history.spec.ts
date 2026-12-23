import { documentEditor, expect, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('a version restored from More options replaces the note, and Undo brings the note back', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  const history = page.getByRole('dialog', { name: 'Version history' });
  // A block the tour gained after it was created: the version made then has none of it.
  const later = 'A callout draws the eye.';
  await expect(editor).toContainText(later);
  await expect(history).toHaveCount(0);

  // On a phone the dock, and More options with it, comes with the caret.
  if (phone) {
    await press(editor.locator('p').first());
  }
  await press(page.getByRole('button', { name: 'More options', exact: true }));
  await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Version history' }));
  await expect(history).toBeVisible();

  // The whole screen on a phone; a large dialog with a mouse, inside the window.
  const panel = await history.locator('.zre-sheet__panel').boundingBox();
  const screen = page.viewportSize();
  if (phone) {
    expect(panel && screen && [Math.round(panel.width), Math.round(panel.height)]).toEqual(
      screen && [screen.width, screen.height],
    );
  } else {
    expect(panel && screen && panel.width <= 960 && panel.width < screen.width && panel.height < screen.height).toBe(
      true,
    );
  }

  await press(history.getByRole('button', { name: /Created/ }));
  const preview = history.locator('.zre-history__preview');
  await expect(preview.locator('h1')).toHaveText('A tour of the editor');
  await expect(preview).not.toContainText(later);
  // As in the read view: no room left above the first block, nor under the last.
  await expect(preview.locator('.zdoc > :first-child')).toHaveCSS('margin-top', '0px');
  await expect(preview.locator('.zdoc > :last-child')).toHaveCSS('margin-bottom', '0px');

  await press(history.getByRole('button', { name: 'Restore this version' }));
  await expect(history).toBeHidden();
  await expect(editor.locator('h1')).toHaveText('A tour of the editor');
  await expect(editor).not.toContainText(later);
  await expect(page.getByTestId('stored-value')).not.toContainText(later);
  await expect(page.locator('.zre__notice')).toHaveText('Version restored.');

  // Undo beside the notice, or on a phone in the bar by the thumb.
  await press(page.locator(phone ? '.zre-undo-bar .zre-undo' : '.zre__notices .zre-undo'));
  await expect(editor).toContainText(later);
  await expect(page.locator('.zre__notice')).toHaveText('Action undone.');
});
