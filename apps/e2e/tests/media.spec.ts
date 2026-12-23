import type { Locator, Page } from '@playwright/test';

import { FILM_WITH_PLACE } from '../../../testing/film';
import { exifSegment, gpsExif, locationIn, PHOTOSHOP, segment, xmpSegment } from '../../../testing/picture-metadata';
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

/**
 * A photo as a phone's camera writes one, `width` × `height`, made by this
 * browser's own JPEG encoder (a gradient with grain, so that a large one
 * weighs what a photo does), with where it was taken put in after its start
 * as the fixtures have it (testing/picture-metadata.ts: a made-up place):
 * Exif with a GPS directory, its latitude and longitude held apart from it,
 * and the Orientation of a phone held upright (6); XMP with `exif:GPS`; and
 * Photoshop's IPTC, with the place's name.
 */
async function locatedPhoto(page: Page, name: string, width: number, height: number) {
  const encoded = await page.evaluate(
    async ({ width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d')!;
      const gradient = context.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, '#2563eb');
      gradient.addColorStop(1, '#16a34a');
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
      // The same grain each run: a small linear congruential generator.
      const pixels = context.getImageData(0, 0, width, height);
      let seed = 7;
      for (let at = 0; at < pixels.data.length; at += 1) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        if (at % 4 !== 3) {
          pixels.data[at] = pixels.data[at]! + ((seed >>> 24) % 48) - 24;
        }
      }
      context.putImageData(pixels, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      const bytes = new Uint8Array(await blob!.arrayBuffer());
      let binary = '';
      for (let at = 0; at < bytes.length; at += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      }
      return btoa(binary);
    },
    { width, height },
  );
  const made = Buffer.from(encoded, 'base64');
  const metadata = [...exifSegment(gpsExif('MM')), ...xmpSegment(), ...segment(0xed, PHOTOSHOP)];
  return {
    name,
    mimeType: 'image/jpeg',
    buffer: Buffer.concat([made.subarray(0, 2), Buffer.from(metadata), made.subarray(2)]),
  };
}

/**
 * The start of the JPEG in `bytes`, up to and with its first scan's header
 * (SOS): its metadata, before the compressed picture, whose bytes may hold
 * any two in a row, 0x88 0x25 too.
 */
function jpegHead(bytes: Uint8Array): Uint8Array {
  for (let at = 2; at + 4 <= bytes.length;) {
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (bytes[at + 1] === 0xda) {
      return bytes.subarray(0, at + 2 + length);
    }
    at += 2 + length;
  }
  return bytes;
}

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

/** Pastes a screenshot into `editor` where its caret is: a file named `name`, `width` × 24, and no text. Whether the editor took it. */
const pasteScreenshot = (editor: Locator, name: string, width: number): Promise<boolean> =>
  editor.evaluate(
    (element, [fileName, bytes]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], fileName, { type: 'image/png' }));
      const event = new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true });
      if (event.clipboardData !== transfer) {
        // An engine that takes no clipboard into a made event.
        Object.defineProperty(event, 'clipboardData', { value: transfer });
      }
      element.dispatchEvent(event);
      return event.defaultPrevented;
    },
    [name, Array.from(png(width, 24, [22, 163, 74]))] as const,
  );

test('a picture pasted with no text goes in as a picture', async ({ page, press }) => {
  const editor = documentEditor(page);
  await caretAtEnd(editor.locator('p').last(), press);

  expect(await pasteScreenshot(editor, 'chụp.png', 40)).toBe(true);
  await expect(editor.getByRole('group', { name: 'chụp.png' })).toBeVisible();
  await expect(editor.locator('img[alt="chụp.png"]')).toHaveJSProperty('naturalWidth', 40);
  await expect(editor.locator('.zre-upload')).toHaveCount(0);
});

test('typing on while a pasted picture uploads keeps the sentence whole', async ({ page, press }) => {
  const editor = documentEditor(page);
  const line = editor.locator('p').last();
  await caretAtEnd(line, press);
  const start = (await line.textContent()) ?? '';

  expect(await pasteScreenshot(editor, 'chụp.png', 40)).toBe(true);
  await expect(editor.getByRole('group', { name: 'chụp.png' })).toBeVisible();
  // Typed on while it uploads, and once it is in: the caret stays in the line.
  await page.keyboard.type(' một hai ba');
  await expect(editor.locator('img[alt="chụp.png"]')).toHaveJSProperty('naturalWidth', 40);
  await page.keyboard.type(' bốn năm');

  const typed = editor.locator('p', { hasText: 'một hai ba' });
  await expect(typed).toHaveText(`${start} một hai ba bốn năm`);
  // The picture after the line, as it went in where the caret was.
  expect(await typed.evaluate((element) => element.nextElementSibling?.querySelector('img')?.getAttribute('alt'))).toBe(
    'chụp.png',
  );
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

test.describe('on a screen 360 pixels wide', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('a file that did not upload keeps its words readable, its buttons under them', async ({ page, press }) => {
    // In Vietnamese, whose reason and buttons take the most room.
    await page.goto('./?lang=vi');
    const editor = documentEditor(page);
    await caretAtEnd(editor.locator('p').last(), press);
    // The playground fails a file named so the first time it is sent.
    const name = 'fail-báo-cáo-quý-4.png';
    expect(await pasteScreenshot(editor, name, 40)).toBe(true);
    const card = editor.getByRole('group', { name });
    await expect(card.locator('.zre-upload__status')).toHaveText('Không tải lên được.');
    await expect(card.getByRole('button', { name: 'Thử lại' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Bỏ' })).toBeVisible();

    const layout = await card.evaluate((element) => {
      const part = (selector: string) => element.querySelector<HTMLElement>(selector)!;
      const status = part('.zre-upload__status');
      const words = part('.zre-upload__body').getBoundingClientRect();
      const buttons = Array.from(element.querySelectorAll<HTMLElement>('.zre-upload__action'))
        .filter((button) => !button.hidden)
        .map((button) => button.getBoundingClientRect());
      return {
        reasonLines: status.getBoundingClientRect().height / parseFloat(getComputedStyle(status).lineHeight),
        nameCut: part('.zre-upload__name').scrollWidth > part('.zre-upload__name').clientWidth,
        wordsBottom: words.bottom,
        buttonTops: buttons.map((box) => box.top),
        buttonHeights: buttons.map((box) => box.height),
      };
    });
    // The reason on one line, and the whole name: beside the buttons, the reason took three
    // lines, and the name was cut to a few letters.
    expect(Math.round(layout.reasonLines)).toBe(1);
    expect(layout.nameCut).toBe(false);
    // Retry and Remove under the words, still 44 px targets.
    expect(layout.buttonTops).toHaveLength(2);
    for (const top of layout.buttonTops) {
      expect(top).toBeGreaterThanOrEqual(layout.wordsBottom);
    }
    for (const height of layout.buttonHeights) {
      expect(height).toBeGreaterThanOrEqual(44);
    }
  });
});

// Each column too narrow for both buttons side by side, and wide enough for the wider one alone, in any
// font: the English pair is about 25 pixels wider than the Vietnamese one.
for (const [lang, width, buttons] of [
  ['en', 120, ['Retry', 'Remove']],
  ['vi', 98, ['Thử lại', 'Bỏ']],
] as const) {
  test(`a file that did not upload in a narrow table column keeps its buttons in the column (${lang})`, async ({
    page,
    press,
  }) => {
    // A table of two columns `width` pixels wide, kept as the playground's document.
    const cell = (text: string) => `<td colwidth="${width}"><p>${text}</p></td>`;
    await page.evaluate(
      (html) => localStorage.setItem('playground.document', html),
      `<table><tbody><tr>${cell('Ảnh')}${cell('Ghi chú')}</tr></tbody></table><p>Hết bảng</p>`,
    );
    await page.goto(`./?lang=${lang}`);
    const editor = documentEditor(page);
    const column = editor.locator('td').first();
    await caretAtEnd(column.locator('p'), press);
    // The playground fails a file named so the first time it is sent.
    expect(await pasteScreenshot(editor, 'fail-ảnh.png', 40)).toBe(true);
    const card = column.getByRole('group', { name: 'fail-ảnh.png' });
    for (const name of buttons) {
      await expect(card.getByRole('button', { name, exact: true })).toBeVisible();
    }

    const layout = await column.evaluate((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return {
        // The column's room: inside its border and its padding.
        from: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
        to: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
        buttons: Array.from(element.querySelectorAll<HTMLElement>('.zre-upload__action'))
          .filter((button) => !button.hidden)
          .map((button) => {
            const own = getComputedStyle(button);
            const { left, right, height } = button.getBoundingClientRect();
            // Its words: inside its padding.
            return { left: left + parseFloat(own.paddingLeft), right: right - parseFloat(own.paddingRight), height };
          }),
      };
    });
    // Each button's words in the column, each button on a line of its own if need be, and still a 44 px
    // target: beside each other, Remove's words went past the column, over the next one.
    expect(layout.buttons).toHaveLength(2);
    for (const { left, right, height } of layout.buttons) {
      expect(left).toBeGreaterThanOrEqual(layout.from - 1);
      expect(right).toBeLessThanOrEqual(layout.to + 1);
      expect(height).toBeGreaterThanOrEqual(44);
    }
  });
}

test('a photo goes with nothing of where it was taken, as it is or encoded again', async ({ page, press }) => {
  const editor = documentEditor(page);
  // Under 100 KB: sent as it is, its location taken out in place. Over it,
  // and larger than 2048 pixels: decoded and encoded again by the browser.
  const small = await locatedPhoto(page, 'nhỏ.jpg', 64, 48);
  const large = await locatedPhoto(page, 'lớn.jpg', 2400, 1800);
  expect([small.buffer.length < 100 * 1024, large.buffer.length > 100 * 1024]).toEqual([true, true]);
  for (const photo of [small, large]) {
    expect(locationIn(photo.buffer), photo.name).toEqual(
      expect.arrayContaining(['the GPS tag, high byte first', 'the latitude (MM)', 'the longitude (MM)', 'exif:GPS']),
    );
  }

  await pickPictures(page, press, [small, large]);
  await expect.poll(() => uploadedAlts(editor)).toEqual(['nhỏ.jpg', 'lớn.jpg']);

  // Each as the document shows it: fetched from its address.
  const stored = await editor.evaluate((element) =>
    Promise.all(
      Array.from(element.querySelectorAll<HTMLImageElement>('img[src*="/editor/uploads/"]'), async (image) => ({
        name: image.alt,
        size: [image.naturalWidth, image.naturalHeight],
        bytes: Array.from(new Uint8Array(await (await fetch(image.src)).arrayBuffer())),
      })),
    ),
  );
  // What each still holds of where it was taken: a GPS tag in its metadata,
  // or anywhere in it the latitude's and the longitude's exact bytes,
  // exif:GPS, Photoshop's resources, the place's name.
  const evidence = Object.fromEntries(
    stored.map(({ name, bytes }) => {
      const file = Uint8Array.from(bytes);
      const anywhere = locationIn(file).filter((one) => !one.startsWith('the GPS tag'));

      return [name, [...new Set([...locationIn(jpegHead(file)), ...anywhere])]];
    }),
  );
  expect(evidence['nhỏ.jpg']).toEqual([]);
  // WebKit's encoder writes Photoshop's resources into every JPEG it makes,
  // with an empty IPTC record and its digest: no place, as the place's name
  // missing shows, and nothing of the photo's. Chromium's writes none.
  expect(evidence['lớn.jpg']?.filter((one) => one !== 'Photoshop 3.0')).toEqual([]);
  // The small one shows upright, as its Orientation, kept, says; the large
  // one was made smaller, so the browser's encoder wrote it.
  expect(stored.map(({ size }) => size)).toEqual([
    [48, 64],
    [1536, 2048],
  ]);
});

test('a film goes without where it was filmed, and plays as it did', async ({ page, press, browserName }) => {
  const film = Buffer.from(FILM_WITH_PLACE, 'base64');
  expect(film.includes('loci')).toBe(true);
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  const chooser = page.waitForEvent('filechooser');
  await press(page.getByRole('dialog', { name: 'Insert' }).getByRole('button', { name: 'Video A video file' }));
  await (await chooser).setFiles([{ name: 'chuyến đi.mp4', mimeType: 'video/mp4', buffer: film }]);

  const video = documentEditor(page).locator('video[src*="/editor/uploads/"]');
  await expect(video).toHaveCount(1);
  const sent = Buffer.from(
    await video.evaluate(async (element: HTMLVideoElement) =>
      Array.from(new Uint8Array(await (await fetch(element.src)).arrayBuffer())),
    ),
  );
  expect(sent.length).toBe(film.length);
  expect(sent.includes('loci')).toBe(false);

  // Not every WebKit the tests run on can decode it: its bytes above are enough there.
  test.skip(browserName !== 'chromium', 'plays where the browser has its codec');
  const plays = await video.evaluate(async (element: HTMLVideoElement) => {
    const copy = document.createElement('video');
    copy.muted = true;
    copy.src = URL.createObjectURL(await (await fetch(element.src)).blob());
    await copy.play();
    await new Promise((resolve) => copy.addEventListener('ended', resolve, { once: true }));

    return [copy.videoWidth, copy.videoHeight, Math.round(copy.duration), copy.error];
  });
  expect(plays).toEqual([64, 64, 1, null]);
});
