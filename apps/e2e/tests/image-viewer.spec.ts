import { expect, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

// The sample's pictures: one on its own, then a carousel's three slides.
const FIRST = 'Mountains at dawn';
const SECOND = 'A lake under a pale sky';

test('opens a picture full screen, goes to the next, and closes with Escape', async ({ page, press }) => {
  const read = page.getByTestId('read-view');
  // A button once the read view's interactive part has wired it.
  const picture = read.getByRole('button', { name: FIRST });
  await expect(read.locator('.zdoc-carousel--wired')).toBeAttached();
  const address = page.url();

  await press(picture);
  const viewer = page.getByRole('dialog', { name: 'Picture 1 of 4' });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole('img', { name: FIRST })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Close' })).toBeFocused();

  await press(viewer.getByRole('button', { name: 'Next picture' }));
  const next = page.getByRole('dialog', { name: 'Picture 2 of 4' });
  await expect(next.getByRole('img', { name: SECOND })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(picture).toBeFocused();
  // Its history entry is gone, and the page is where it was.
  expect(page.url()).toBe(address);
  await expect(page.getByRole('textbox', { name: 'Document' })).toBeVisible();
});

test("closes on the browser's Back, leaving the page where it was", async ({ page, press }) => {
  const read = page.getByTestId('read-view');
  await expect(read.locator('.zdoc-carousel--wired')).toBeAttached();
  const address = page.url();

  await press(read.getByRole('button', { name: SECOND }));
  await expect(page.getByRole('dialog', { name: 'Picture 2 of 4' })).toBeVisible();
  await page.goBack();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(page.url()).toBe(address);
  await expect(read.getByRole('button', { name: FIRST })).toBeVisible();
});
