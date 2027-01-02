import { deflateSync } from 'node:zlib';

import { type Locator, type Page, test as base, expect } from '@playwright/test';

/** Presses a control as this device's user would. */
export type Press = (target: Locator) => Promise<void>;

/** Taps closer together than this are one double tap to the browser: a hand is slower. */
const DOUBLE_TAP_MS = 400;

export const test = base.extend<{ phone: boolean; press: Press }>({
  // A phone: the toolbar docks on the keyboard, and "+" and the suggestions open over it.
  phone: async ({ hasTouch }, use) => {
    await use(hasTouch);
  },
  // A finger on a phone, the mouse elsewhere. WebKit's emulated tap sends no click after a
  // prevented pointerdown, which the toolbar's buttons prevent so that the keyboard stays up;
  // Safari on an iPhone does click. So a WebKit phone presses with the mouse, at the same place.
  press: async ({ hasTouch, browserName }, use) => {
    const finger = hasTouch && browserName !== 'webkit';
    let lastTap = 0;
    await use(async (target) => {
      if (!finger) {
        return target.click();
      }
      const wait = lastTap + DOUBLE_TAP_MS - Date.now();
      if (wait > 0) {
        await target.page().waitForTimeout(wait);
      }
      await target.tap();
      lastTap = Date.now();
    });
  },
});

export { expect };

/** The editor on the playground's first page. */
export const documentEditor = (page: Page): Locator => page.getByRole('textbox', { name: 'Document' });

/** Presses `block`, then moves the caret to the end of its text. */
export async function caretAtEnd(block: Locator, press: Press): Promise<void> {
  await press(block);
  // A tap moves the caret a moment after the finger lifts: wait for it, or it lands after ours.
  await expect.poll(() => block.evaluate((element) => element.contains(getSelection()?.anchorNode ?? null))).toBe(true);
  await block.evaluate(async (element) => {
    // The editor reads the new place on the selectionchange: keys sent before it would act at the old one.
    const read = new Promise((resolve) => {
      document.addEventListener('selectionchange', resolve, { once: true });
      setTimeout(resolve, 500);
    });
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    await read;
  });
}

/**
 * Selects all of `block`, once the caret is in it: no keyboard does it on every device, since an
 * iPhone on another system than a Mac takes other keys.
 */
export async function selectAllOf(block: Locator): Promise<void> {
  await block.evaluate(async (element) => {
    // The editor reads the new selection on the selectionchange.
    const read = new Promise((resolve) => {
      document.addEventListener('selectionchange', resolve, { once: true });
      setTimeout(resolve, 500);
    });
    const selection = getSelection();
    selection?.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection?.addRange(range);
    await read;
  });
}

/**
 * Puts a keyboard over the lowest `height` px of the screen, or takes it away with 0: no browser here draws one. An
 * iPhone's covers the page, which keeps its height, and only the visual viewport says so.
 */
export const putKeyboard = (page: Page, height: number): Promise<void> =>
  page.evaluate((covered) => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: window.innerHeight - covered });
    viewport.dispatchEvent(new Event('resize'));
  }, height);

/** Where `target` is, once it is there: what the page is drawing anew is gone for a moment. */
export async function boxOf(target: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  let box = await target.boundingBox();
  await expect(async () => {
    box ??= await target.boundingBox();
    expect(box).not.toBeNull();
  }).toPass();

  return box!;
}

/** Where a part of the page begins and ends on the screen, from its top. */
export async function edges(target: Locator): Promise<number[]> {
  const box = await target.boundingBox();
  return box ? [Math.round(box.y), Math.round(box.y + box.height)] : [];
}

/** The text of `element` as its writer sees it, without other people's carets and their names. */
export const ownText = (element: Locator): Promise<string | null> =>
  element.evaluate((node) => {
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll('.collaboration-carets__caret').forEach((caret) => caret.remove());
    return copy.textContent;
  });

/** Starts an empty paragraph right after `block`. */
export async function newLineAfter(block: Locator, press: Press): Promise<void> {
  await caretAtEnd(block, press);
  await block.page().keyboard.press('Enter');
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(bytes: Buffer): number {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}

/** A picture of one colour, made here, so the tests carry no image files. */
export function png(width: number, height: number, rgb: readonly [number, number, number]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // red, green and blue
  // Each row: filter 0, then its pixels.
  const row = Buffer.from([0, ...Array.from({ length: width }, () => rgb).flat()]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
