import { caretAtEnd, documentEditor, expect, test } from './support';

// Chromium has a microphone that beeps, and says yes to whoever asks for it. No other engine has.
test.use({
  launchOptions: async ({ browserName }, use) => {
    await use(
      browserName === 'chromium'
        ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }
        : {},
    );
  },
});
test.skip(({ browserName }) => browserName !== 'chromium', 'needs a microphone that is not one');

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('a voice note is recorded, heard, put in, and plays in the editor and the read view', async ({ page, press }) => {
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  await press(
    page.getByRole('dialog', { name: 'Insert' }).getByRole('button', { name: 'Voice note Records what you say' }),
  );
  const sheet = page.getByRole('dialog', { name: 'Voice note' });
  await expect(sheet.getByRole('status')).toHaveText('Recording');
  // Its beep, once a second and short, is heard: the meter moves.
  const loudest = await sheet.locator('.zre-voice__meter').evaluate(async (meter: HTMLElement) => {
    let most = 0;
    for (const until = performance.now() + 2200; performance.now() < until;) {
      most = Math.max(most, Number(meter.style.getPropertyValue('--zre-voice-level')));
      await new Promise(requestAnimationFrame);
    }

    return most;
  });
  expect(loudest).toBeGreaterThan(0.01);
  await expect(sheet.locator('.zre-voice__time')).toHaveText(/^0:0[23]$/);
  await press(sheet.getByRole('button', { name: 'Stop' }));
  await expect(sheet.getByRole('status')).toHaveText(/^Recorded 0:0[234]$/);
  await press(sheet.getByRole('button', { name: 'Insert', exact: true }));
  await expect(sheet).toBeHidden();

  for (const place of [documentEditor(page), page.getByTestId('read-view')]) {
    const player = place.locator('audio[src*="/editor/uploads/"]');
    await expect(player).toHaveCount(1);
    await expect(player).toHaveAttribute('aria-label', /^Voice note \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.(m4a|weba)$/);
    // Played from its own bytes, to the end, as a phone would hear it.
    const heard = await player.evaluate(async (element: HTMLAudioElement) => {
      const copy = new Audio(URL.createObjectURL(await (await fetch(element.src)).blob()));
      copy.muted = true;
      await copy.play();
      await new Promise((resolve) => copy.addEventListener('ended', resolve, { once: true }));

      return copy.currentTime;
    });
    expect(heard).toBeGreaterThan(1.5);
  }
});

test('"/voice" records too, and closing it puts nothing in', async ({ page, press, phone }) => {
  test.skip(phone, 'the "/" menu is for the mouse and keyboard');
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await page.keyboard.press('Enter');
  await page.keyboard.type('/voice');
  await press(page.getByRole('listbox', { name: 'Blocks' }).getByRole('option', { name: /^Voice note/ }));
  const sheet = page.getByRole('dialog', { name: 'Voice note' });
  await expect(sheet.getByRole('status')).toHaveText('Recording');
  await page.mouse.click(20, 60);
  await expect(sheet.getByRole('status')).toHaveText('Recording');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(documentEditor(page).locator('audio[src*="/editor/uploads/"]')).toHaveCount(0);
});

test('on a phone, leaving the app ends it, and keeps what was said until then', async ({ page, press, phone }) => {
  test.skip(!phone, 'a computer goes on recording');
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  await press(
    page.getByRole('dialog', { name: 'Insert' }).getByRole('button', { name: 'Voice note Records what you say' }),
  );
  const sheet = page.getByRole('dialog', { name: 'Voice note' });
  await expect(sheet.locator('.zre-voice__time')).toHaveText('0:02');
  // As the browser says it when the person goes to another app.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(sheet.getByRole('status')).toHaveText(/^Recorded 0:0[23]It stopped as you left the app/);
  const heard = await sheet.locator('audio').evaluate(async (player: HTMLAudioElement) => {
    player.muted = true;
    await player.play();
    await new Promise((resolve) => player.addEventListener('ended', resolve, { once: true }));

    return player.currentTime;
  });
  expect(heard).toBeGreaterThan(1.5);
  expect(heard).toBeLessThan(4);
});

test('a voice note is turned into text, right below it, and one Undo takes the words away', async ({
  page,
  phone,
  press,
}) => {
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  await press(
    page.getByRole('dialog', { name: 'Insert' }).getByRole('button', { name: 'Voice note Records what you say' }),
  );
  const sheet = page.getByRole('dialog', { name: 'Voice note' });
  await page.waitForTimeout(1_200);
  await press(sheet.getByRole('button', { name: 'Stop' }));
  await press(sheet.getByRole('button', { name: 'Insert', exact: true }));

  // The sample has a recording of its own, further up.
  await expect(documentEditor(page).locator('.zre-audio')).toHaveCount(2);
  const file = documentEditor(page).locator('.zre-audio').last();
  await press(file.getByRole('button', { name: 'Turn into text' }));
  await expect(file.getByRole('status')).toHaveText('Turning it into text…');
  // Cancelled, and asked for again.
  await press(file.getByRole('button', { name: 'Cancel' }));
  await press(file.getByRole('button', { name: 'Turn into text' }));
  const below = file.locator('xpath=following-sibling::p');
  await expect(below.nth(0)).toHaveText('Mai họp lúc chín giờ.');
  await expect(below.nth(1)).toHaveText('Nhớ mang báo cáo.');
  await expect(page.getByTestId('read-view')).toContainText('Nhớ mang báo cáo.');
  const box = await file.getByRole('button', { name: 'Turn into text' }).boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);

  // Beside the notice that says so.
  await press(page.locator(phone ? '.zre-undo-bar .zre-undo' : '.zre__notices .zre-undo'));
  await expect(documentEditor(page)).not.toContainText('Mai họp lúc chín giờ.');
  await expect(documentEditor(page).locator('.zre-audio')).toHaveCount(2);
});
