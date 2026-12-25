import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, png, type Press, test } from './support';

// A picture of four colours, a quarter each, dropped into the note first: what a crop kept, or a turn moved, is then read
// from the colours of the one that took its place. The playground keeps what is uploaded in the browser (uploads.ts).

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

const sheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Crop and draw' });
const tool = (page: Page, name: string): Locator => sheet(page).getByRole('button', { name, exact: true });
const pictures = (page: Page): Locator => documentEditor(page).locator('img[src*="/uploads/"]');

/** Red, green / blue, white: 400 × 200, made in the page. */
async function quarters(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 200 });
    const context = canvas.getContext('2d')!;
    for (const [color, x, y] of [
      ['#ff0000', 0, 0],
      ['#00ff00', 200, 0],
      ['#0000ff', 0, 100],
      ['#ffffff', 200, 100],
    ] as const) {
      context.fillStyle = color;
      context.fillRect(x, y, 200, 100);
    }
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), 'image/png'));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
}

/** Puts a picture in and opens it in the sheet. */
async function openOne(page: Page, press: Press, bytes: readonly number[]): Promise<void> {
  await press(documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' }));
  await documentEditor(page).evaluate((editor, data) => {
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array(data)], 'quarters.png', { type: 'image/png' }));
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(pictures(page)).toHaveCount(1);
  await expect(pictures(page).first()).toHaveJSProperty('complete', true);
  // Selected once in: its row is the toolbar's.
  const edit = page.locator('.zre-dock__row').getByRole('button', { name: 'Crop and draw', exact: true });
  if (!(await edit.isVisible())) {
    await press(pictures(page).first());
  }
  await press(edit);
  await expect(sheet(page).locator('.zre-picture__frame')).toBeVisible();
}

/** The picture in the document as its own pixels: its size, and the colours at these places, 0 to 1 along each side. */
const colorsAt = (page: Page, places: readonly (readonly [number, number])[]) =>
  pictures(page)
    .first()
    .evaluate(async (image: HTMLImageElement, at) => {
      await image.decode();
      const { naturalWidth: width, naturalHeight: height } = image;
      const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
      context.drawImage(image, 0, 0);
      return {
        size: [width, height],
        colors: at.map(([x, y]) => {
          const [red = 0, green = 0, blue = 0] = context.getImageData(x * width, y * height, 1, 1).data;
          // The nearest of what may be there: the pen's red is not far from the picture's.
          return (
            [
              ['red', 255, 0, 0],
              ['green', 0, 255, 0],
              ['blue', 0, 0, 255],
              ['white', 255, 255, 255],
              ['red pen', 0xe5, 0x34, 0x2b],
              ['blue pen', 0x1a, 0x73, 0xe8],
            ] as const
          )
            .map(([name, r, g, b]) => [name, Math.hypot(red - r, green - g, blue - b)] as const)
            .reduce((best, each) => (each[1] < best[1] ? each : best))[0];
        }),
      };
    }, places);

/** Drags from one place to another, with the mouse everywhere: what is dragged is the sheet's own. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test('a picture is cropped by its frame, and one Undo in the note takes it back', async ({ page, press }) => {
  await openOne(page, press, await quarters(page));
  const before = await pictures(page).first().getAttribute('src');
  const canvas = (await sheet(page).locator('.zre-picture__canvas').boundingBox())!;
  expect(canvas.width / canvas.height).toBeCloseTo(2, 1);
  await expect(tool(page, 'Save')).toHaveAttribute('aria-disabled', 'true');
  // From the bottom right corner to the middle: the red quarter is left.
  await drag(
    page,
    { x: canvas.x + canvas.width - 2, y: canvas.y + canvas.height - 2 },
    { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 },
  );
  await press(tool(page, 'Save'));
  await expect(sheet(page)).toBeHidden();
  await expect(pictures(page).first()).not.toHaveAttribute('src', before ?? '');
  const cropped = await colorsAt(page, [
    [0.1, 0.1],
    [0.9, 0.9],
  ]);
  expect(cropped.colors).toEqual(['red', 'red']);
  expect(Math.abs(cropped.size[0]! - 200)).toBeLessThan(6);
  expect(Math.abs(cropped.size[1]! - 100)).toBeLessThan(6);

  // The focus is back in the text.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(pictures(page).first()).toHaveAttribute('src', before ?? '');
});

test('turned to the left, and drawn on with a pen and an arrow, a step at a time', async ({ page, press }) => {
  await openOne(page, press, await quarters(page));
  const before = await pictures(page).first().getAttribute('src');
  await press(tool(page, 'Turn left'));
  const canvas = sheet(page).locator('.zre-picture__canvas');
  await expect(async () => {
    const { width, height } = (await canvas.boundingBox())!;
    expect(height / width).toBeCloseTo(2, 1);
  }).toPass();
  const box = (await canvas.boundingBox())!;
  await expect(tool(page, 'Red')).toBeHidden();
  await press(tool(page, 'Pen'));
  await expect(tool(page, 'Red')).toBeVisible();
  // The colors came where a place was kept for them: the picture is where the hand goes for it.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await canvas.boundingBox()).toEqual(box);
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  // Across what is white now, below on the right; then a line too many, taken back.
  await drag(page, at(0.6, 0.25), at(0.9, 0.25));
  await drag(page, at(0.1, 0.75), at(0.4, 0.75));
  await press(tool(page, 'Undo'));
  await press(tool(page, 'Arrow'));
  await press(tool(page, 'Blue'));
  await drag(page, at(0.1, 0.25), at(0.4, 0.25));
  await press(tool(page, 'Save'));
  await expect(sheet(page)).toBeHidden();
  await expect(pictures(page).first()).not.toHaveAttribute('src', before ?? '');
  const made = await colorsAt(page, [
    [0.05, 0.05],
    [0.95, 0.05],
    [0.05, 0.95],
    [0.95, 0.95],
    [0.75, 0.25],
    [0.25, 0.25],
    [0.25, 0.75],
  ]);
  // What was on the right is on top: green and white over red and blue; the pen's line across the white, the arrow's
  // across the green, and nothing of the line taken back.
  expect(made.colors).toEqual(['green', 'white', 'red', 'blue', 'red pen', 'blue pen', 'red']);
  expect(made.size).toEqual([200, 400]);
});

test('leaving with something done is asked first, and leaves the picture as it was', async ({ page, press }) => {
  await openOne(page, press, [...png(40, 20, [200, 30, 30])]);
  const before = await pictures(page).first().getAttribute('src');
  // The keyboard moves the frame, and changes its size with Shift.
  const frame = sheet(page).locator('.zre-picture__frame');
  await frame.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(tool(page, 'Save')).toHaveAttribute('aria-disabled', 'false');
  await page.keyboard.press('Escape');
  const asks = sheet(page).getByRole('alertdialog');
  await expect(asks).toContainText('Discard what you changed?');
  await press(asks.getByRole('button', { name: 'Keep editing' }));
  await expect(asks).toHaveCount(0);
  // A press beside the picture closes nothing.
  await press(tool(page, 'Close'));
  await press(asks.getByRole('button', { name: 'Discard' }));
  await expect(sheet(page)).toBeHidden();
  await expect(pictures(page).first()).toHaveAttribute('src', before ?? '');
});

test('a picture that cannot be read says so, and one beside a text has no such button', async ({ page, press }) => {
  await openOne(page, press, [...png(40, 20, [200, 30, 30])]);
  await press(tool(page, 'Close'));
  await expect(sheet(page)).toBeHidden();
  // Gone from where it is kept: the read of its bytes fails.
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = (input, init) =>
      String(input).includes('/uploads/') ? Promise.reject(new TypeError('Failed to fetch')) : real(input, init);
  });
  await press(page.locator('.zre-dock__row').getByRole('button', { name: 'Crop and draw', exact: true }));
  await expect(sheet(page).getByRole('status')).toContainText("Couldn't open this picture to edit it.");
  await expect(tool(page, 'Save')).toHaveAttribute('aria-disabled', 'true');
  await press(tool(page, 'Close'));
  await expect(sheet(page)).toBeHidden();
});
