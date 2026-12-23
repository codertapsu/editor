import type { Locator, Page } from '@playwright/test';

import { LONG_FILM } from '../../../testing/film';
import { caretAtEnd, documentEditor, expect, type Press, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

/** A minute of silence: a WAV of 8,000 samples a second, a byte each, which every browser engine plays. */
function silence(): Buffer {
  const samples = 60 * 8000;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16); // the format's own length
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // one channel
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(samples, 40);

  return Buffer.concat([header, Buffer.alloc(samples, 128)]);
}

/** Puts a file in after the last paragraph, through "+". */
async function insert(
  page: Page,
  press: Press,
  item: string,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  const chooser = page.waitForEvent('filechooser');
  await press(page.getByRole('dialog', { name: 'Insert' }).getByRole('button', { name: item }));
  await (await chooser).setFiles([file]);
}

/** Plays it as its reader does, from where it is; where it is once it plays. */
const play = (player: Locator): Promise<number> =>
  player.evaluate(async (element: HTMLMediaElement) => {
    element.muted = true;
    await element.play();
    // Its first moments: it may still be going to its place.
    await new Promise((resolve) => setTimeout(resolve, 400));

    return element.currentTime;
  });

/** Takes the timeline to `time`, and stops there. */
const stopAt = (player: Locator, time: number): Promise<void> =>
  player.evaluate(async (element: HTMLMediaElement, to) => {
    const there = new Promise((resolve) => element.addEventListener('seeked', resolve, { once: true }));
    element.currentTime = to;
    await there;
    const stopped = new Promise((resolve) => element.addEventListener('pause', resolve, { once: true }));
    element.pause();
    await stopped;
  }, time);

test('a sound file goes on where it was stopped: in the read view, and on another visit', async ({ page, press }) => {
  await insert(page, press, 'File Any document, kept as a download', {
    name: 'talk.wav',
    mimeType: 'audio/wav',
    buffer: silence(),
  });
  const inEditor = documentEditor(page).locator('audio[src*="/editor/uploads/"]');
  const inRead = page.getByTestId('read-view').locator('audio[src*="/editor/uploads/"]');
  await expect(inEditor).toHaveCount(1);
  await expect(inRead).toHaveCount(1);

  expect(await play(inEditor)).toBeLessThan(5);
  await stopAt(inEditor, 40);
  const goneOn = await play(inRead);
  expect(goneOn).toBeGreaterThanOrEqual(40);
  expect(goneOn).toBeLessThan(45);
  await stopAt(inRead, 20);

  await page.reload();
  const again = await play(inEditor);
  expect(again).toBeGreaterThanOrEqual(20);
  expect(again).toBeLessThan(25);
  // Heard to its end, it starts over.
  await stopAt(inEditor, 59);
  await page.reload();
  expect(await play(inEditor)).toBeLessThan(5);
});

test('a film shows where it was stopped before it plays', async ({ page, press, browserName }) => {
  test.skip(browserName !== 'chromium', 'plays where the browser has its codec');
  await insert(page, press, 'Video A video file', {
    name: 'film.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from(LONG_FILM, 'base64'),
  });
  const inEditor = documentEditor(page).locator('video[src*="/editor/uploads/"]');
  const inRead = page.getByTestId('read-view').locator('video[src*="/editor/uploads/"]');
  await expect(inEditor).toHaveCount(1);
  expect(await play(inEditor)).toBeLessThan(5);
  await stopAt(inEditor, 30);

  await page.reload();
  for (const film of [inEditor, inRead]) {
    await film.scrollIntoViewIfNeeded();
    await expect(film).toHaveJSProperty('currentTime', 30);
    await expect(film).toHaveJSProperty('paused', true);
  }
});
