import { documentEditor, expect, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

// The sample's pictures: one on its own, then a carousel's three slides.
const FIRST = 'Mountains at dawn';

test('View shows the selected picture full screen, and Escape brings the editor back to it', async ({
  page,
  press,
}) => {
  const editor = documentEditor(page);
  const picture = editor.getByRole('img', { name: FIRST });
  const block = editor.locator('.zre-media--image', { has: page.getByRole('img', { name: FIRST }) });
  await press(picture);
  await expect(block).toHaveClass(/\bProseMirror-selectednode\b/);

  await press(page.getByRole('button', { name: 'View picture' }));
  const viewer = page.getByRole('dialog', { name: 'Picture 1 of 4' });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole('img', { name: FIRST })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Close' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // A picture in an editor holds no focus of its own: the editor has it, the picture still selected.
  await expect(editor).toBeFocused();
  await expect(block).toHaveClass(/\bProseMirror-selectednode\b/);
});
