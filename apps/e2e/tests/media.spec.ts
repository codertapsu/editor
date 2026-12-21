import type { Locator, Page } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, png, type Press, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

/** A picture the test hands the page: its name, and a PNG of `width` × 24 of one colour. */
const picture = (name: string, width: number, rgb: readonly [number, number, number] = [220, 38, 38]) => ({
  name,
  mimeType: 'image/png',
  buffer: png(width, 24, rgb),
});

/** The pictures the playground uploaded (to this origin), by their description, in the editor's order. */
const uploadedAlts = (editor: Locator): Promise<string[]> =>
  editor.evaluate((element) =>
    Array.from(element.querySelectorAll<HTMLImageElement>('img[src*="/editor/uploads/"]'), (image) => image.alt),
  );

/** Opens the "+" sheet at the end of the last line and picks `files` with its Image item. */
async function pickPictures(page: Page, press: Press, files: ReturnType<typeof picture>[]): Promise<void> {
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  const sheet = page.getByRole('dialog', { name: 'Insert' });
  const chooser = page.waitForEvent('filechooser');
  await press(sheet.getByRole('button', { name: 'Image From your photos or camera' }));
  await (await chooser).setFiles(files);
  await expect(sheet).toBeHidden();
}

test('two pictures picked at once show as cards, then go in in their order', async ({ page, press }) => {
  const editor = documentEditor(page);
  await pickPictures(page, press, [picture('một.png', 64), picture('hai.png', 32, [37, 99, 235])]);

  // A card each while they upload, in their order, and nothing in the stored value yet.
  const cards = editor.locator('.zre-upload');
  await expect(cards.locator('.zre-upload__name')).toHaveText(['một.png', 'hai.png']);
  await expect(cards.first().getByRole('progressbar')).toBeVisible();
  await expect(page.getByTestId('stored-value')).not.toContainText('/editor/uploads/');

  await expect(cards).toHaveCount(0);
  await expect.poll(() => uploadedAlts(editor)).toEqual(['một.png', 'hai.png']);
  await expect(editor.locator('img[alt="một.png"]')).toHaveJSProperty('naturalWidth', 64);
  await expect(editor.locator('img[alt="hai.png"]')).toHaveJSProperty('naturalWidth', 32);
  await expect(page.getByTestId('stored-value')).toContainText('/editor/uploads/');
});

test('a picture pasted with no text goes in as a picture', async ({ page, press }) => {
  const editor = documentEditor(page);
  await caretAtEnd(editor.locator('p').last(), press);
  // A screenshot on the clipboard: a file, and no text.
  const pasted = await editor.evaluate(
    (element, bytes) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], 'chụp.png', { type: 'image/png' }));
      const event = new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true });
      if (event.clipboardData !== transfer) {
        // An engine that takes no clipboard into a made event.
        Object.defineProperty(event, 'clipboardData', { value: transfer });
      }
      element.dispatchEvent(event);
      return event.defaultPrevented;
    },
    Array.from(png(40, 24, [22, 163, 74])),
  );

  expect(pasted).toBe(true);
  await expect(editor.getByRole('group', { name: 'chụp.png' })).toBeVisible();
  await expect(editor.locator('img[alt="chụp.png"]')).toHaveJSProperty('naturalWidth', 40);
  await expect(editor.locator('.zre-upload')).toHaveCount(0);
});

test('a file dropped on the editor goes in where it was dropped', async ({ page }) => {
  const editor = documentEditor(page);
  const heading = editor.locator('h1');
  const box = await heading.boundingBox();
  expect(box).not.toBeNull();
  const point = { x: box!.x + box!.width / 4, y: box!.y + box!.height / 2 };
  // Files dragged over the editor, as from the desktop, then dropped on its heading.
  const drag = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['Ghi chú cho buổi họp.'], 'ghi-chú.txt', { type: 'text/plain' }));
    return transfer;
  });
  const fire = (type: string) =>
    editor.evaluate(
      (element, { type, point, transfer }) => {
        const init = { bubbles: true, cancelable: true, clientX: point.x, clientY: point.y, dataTransfer: transfer };
        const event = new DragEvent(type, init);
        if (event.dataTransfer !== transfer) {
          Object.defineProperty(event, 'dataTransfer', { value: transfer });
        }
        element.dispatchEvent(event);
      },
      { type, point, transfer: drag },
    );

  // While they are over it, the editor shows that it takes them.
  const root = page.locator('.zre', { has: editor });
  await fire('dragenter');
  await fire('dragover');
  await expect(root).toHaveClass(/\bzre--drop\b/);
  await fire('drop');
  await expect(root).not.toHaveClass(/\bzre--drop\b/);

  // After the heading it was dropped on, before the line that followed it.
  await expect(editor.locator('h1 + .zre-upload')).toHaveAccessibleName('ghi-chú.txt');
  await expect(editor.locator('h1 + a[data-type="file"]')).toHaveText('ghi-chú.txt');
  await expect(editor.locator('h1 + a[data-type="file"] + p')).toContainText('Everything here can be edited.');
});

test('Cancel calls an upload off, and nothing goes in', async ({ page, press }) => {
  const editor = documentEditor(page);
  await pickPictures(page, press, [picture('bỏ-dở.png', 48)]);
  const card = editor.getByRole('group', { name: 'bỏ-dở.png' });
  await expect(card).toBeVisible();

  await press(card.getByRole('button', { name: 'Cancel' }));
  await expect(card).toBeHidden();
  // Past the time the upload would have taken: still nothing, and no word of a failure.
  await page.waitForTimeout(2500);
  expect(await uploadedAlts(editor)).toEqual([]);
  await expect(page.getByTestId('stored-value')).not.toContainText('/editor/uploads/');
  await expect(page.locator('.zre', { has: editor }).locator('.zre__notice')).toHaveText('');
});

test('a file that did not upload says so, and Retry sends it again', async ({ page, press }) => {
  const editor = documentEditor(page);
  // The playground fails a file named so the first time it is sent.
  await pickPictures(page, press, [picture('fail.png', 56)]);
  const card = editor.getByRole('group', { name: 'fail.png' });
  await expect(card).toContainText("Couldn't upload.");
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeHidden();
  await expect(card.getByRole('button', { name: 'Remove' })).toBeVisible();

  await press(card.getByRole('button', { name: 'Retry' }));
  await expect(card.getByRole('button', { name: 'Retry' })).toBeHidden();
  await expect(card.getByRole('progressbar')).toBeVisible();
  await expect(card).toBeHidden();
  await expect.poll(() => uploadedAlts(editor)).toEqual(['fail.png']);
  await expect(editor.locator('img[alt="fail.png"]')).toHaveJSProperty('naturalWidth', 56);
});
