import type { Locator, Page } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, test } from './support';

/** The words and characters a status line gives, its numbers as English writes them. */
async function counted(line: Locator): Promise<{ words: number; characters: number }> {
  const text = (await line.textContent()) ?? '';
  const [, words = '', characters = ''] = /^([\d,]+) words? · ([\d,]+) characters? · /.exec(text) ?? [];
  return { words: Number(words.replace(/,/g, '')), characters: Number(characters.replace(/,/g, '')) };
}

/** Where the caret is: the text it is in, and how far into it. */
const caretOf = (page: Page): Promise<[string | null, number | null]> =>
  page.evaluate(() => [getSelection()?.focusNode?.textContent ?? null, getSelection()?.focusOffset ?? null]);

/** Whether `inner` is drawn within `outer`, to half a pixel. */
async function within(inner: Locator, outer: Locator): Promise<boolean> {
  const [a, b] = [await inner.boundingBox(), await outer.boundingBox()];
  return Boolean(
    a &&
    b &&
    a.x >= b.x - 0.5 &&
    a.y >= b.y - 0.5 &&
    a.x + a.width <= b.x + b.width + 0.5 &&
    a.y + a.height <= b.y + b.height + 0.5,
  );
}

test.describe('with a mouse', () => {
  test.beforeEach(async ({ page, phone }) => {
    test.skip(phone, 'the status line is for a mouse; a phone has Info in More options');
    await page.goto('./');
  });

  test("a note's status line sits inside its frame, under the text, and follows typing", async ({ page, press }) => {
    const editor = documentEditor(page);
    const line = page.locator('.zre-counts__line');
    await expect(line).toHaveText(/^[\d,]+ words · [\d,]+ characters · \d+ min read$/);
    const frame = page.locator('.zre__content');
    expect(await within(line, frame)).toBe(true);
    // Under the last line of text, never over it.
    const [text, foot] = [await editor.boundingBox(), await line.boundingBox()];
    expect(text && foot && text.y + text.height <= foot.y + 0.5).toBe(true);
    // Quiet: a screen reader reads it on demand.
    await expect(page.locator('.zre-counts [aria-live], .zre-counts[aria-live]')).toHaveCount(0);

    const before = await counted(line);
    await caretAtEnd(editor.locator('p').last(), press);
    await page.keyboard.type(' Two more');
    await expect.poll(() => counted(line)).toEqual({ words: before.words + 2, characters: before.characters + 9 });
  });

  test('it speaks the editor’s language, numbers and all', async ({ page }) => {
    await page.getByLabel('Editor language').selectOption('vi');
    await expect(page.locator('.zre-counts__line')).toHaveText(/^[\d.]+ từ · \d{1,3}(\.\d{3})+ ký tự · \d+ phút đọc$/);
  });

  test('a click on the status line keeps the text focused, and its caret where it was', async ({ page, press }) => {
    const editor = documentEditor(page);
    const line = page.locator('.zre-counts__line');
    await expect(line).toBeVisible();
    await caretAtEnd(editor.locator('p').last(), press);
    await page.keyboard.press('ArrowLeft');
    const before = await caretOf(page);

    // Right under the last line, where the mouse goes to put the caret at the end.
    await press(line);
    await expect(editor).toBeFocused();
    expect(await caretOf(page)).toEqual(before);
    await page.keyboard.type('!');
    await expect(editor.locator('p').last()).toContainText('!');
  });

  test('a comment shows no counts', async ({ page }) => {
    await expect(page.locator('.zre-counts__line')).toBeVisible();
    await page.getByLabel('Profile').selectOption('comment');
    await expect(documentEditor(page)).toBeVisible();
    await expect(page.locator('.zre-counts')).toHaveCount(0);
  });
});

test("a note's status line has its row before its code comes: the frame keeps its size", async ({ page, phone }) => {
  test.skip(phone, 'the status line is for a mouse; a phone has Info in More options');
  // Its code held back, as on a slow network.
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/counts-line[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('./');
  await expect(documentEditor(page)).toBeVisible();
  await expect(page.locator('.zre-counts--shown')).toHaveCount(1);
  await expect(page.locator('.zre-counts__line')).toHaveCount(0);
  const frame = page.locator('.zre__content');
  const before = await frame.boundingBox();

  release();
  await expect(page.locator('.zre-counts__line')).toBeVisible();
  expect(await frame.boundingBox()).toEqual(before);
});

test.describe('on a phone', () => {
  test.beforeEach(async ({ page, phone }) => {
    test.skip(!phone, 'a phone has Info in More options; a mouse has the status line');
    await page.goto('./');
  });

  test('Info in More options opens the counts, and closes back to the text', async ({ page, press }) => {
    const editor = documentEditor(page);
    await expect(editor.locator('p').first()).toBeVisible();
    await expect(page.locator('.zre-counts')).toHaveCount(0);

    await press(editor.locator('p').first());
    await press(page.getByRole('button', { name: 'More options' }));
    const more = page.getByRole('dialog', { name: 'More options' });
    await press(more.getByRole('button', { name: 'Info' }));
    await expect(more).toBeHidden();
    const info = page.getByRole('dialog', { name: 'Info' });
    await expect(info).toBeVisible();
    await expect(info.locator('dt')).toHaveText(['Words', 'Characters', 'Reading time']);
    await expect(info.locator('dd')).toHaveText([/^\d[\d,]*$/, /^\d{1,3}(,\d{3})+$/, /^\d+ min read$/]);
    // The whole sheet on the screen.
    const box = await info.locator('.zre-sheet__panel').boundingBox();
    const screen = page.viewportSize();
    expect(box && screen && box.y >= 0 && Math.round(box.y + box.height) <= screen.height).toBe(true);

    await press(info.getByRole('button', { name: 'Close', exact: true }));
    await expect(info).toBeHidden();
    await expect(editor).toBeFocused();
  });
});

test('a comment over its soft limit says by how much, keeps every character, and Send waits', async ({
  page,
  press,
}) => {
  await page.goto('./comment.html');
  const composer = page.getByTestId('composer');
  const box = composer.getByRole('textbox', { name: 'Comment' });
  const counter = composer.locator('.zre-counts__limit');
  const shown = counter.locator('[aria-hidden="true"]');
  const spoken = composer.locator('.zre-counts [aria-live="polite"]');
  const send = composer.getByRole('button', { name: 'Send' });

  // 280 allowed: the counter shows from 224, 80% of it.
  await press(box);
  await page.keyboard.type('x'.repeat(223));
  // Counted by then, with nothing to show.
  await page.waitForTimeout(500);
  await expect(counter).toHaveCount(0);
  await expect(spoken).toHaveText('');
  await page.keyboard.type('x');
  await expect(shown).toHaveText('224/280');
  // In words for a screen reader, which hears them as the text crosses 80% of the limit.
  await expect(counter.locator('.zre-visually-hidden')).toHaveText('224 of 280 characters');
  await expect(spoken).toHaveText('224 of 280 characters');
  await expect(send).toBeEnabled();
  // Inside the frame, at its end.
  const frame = composer.locator('.zre__content');
  expect(await within(counter, frame)).toBe(true);
  const [counterBox, frameBox] = [await counter.boundingBox(), await frame.boundingBox()];
  expect(counterBox && frameBox && frameBox.x + frameBox.width - (counterBox.x + counterBox.width)).toBeLessThan(20);
  const near = await counter.evaluate((element) => getComputedStyle(element).color);

  await page.keyboard.type('y'.repeat(61));
  await expect(shown).toHaveText('−5');
  await expect(counter.locator('.zre-visually-hidden')).toHaveText('5 characters over the limit');
  // Said once, as the text went over: by as much as it was over then.
  await expect(spoken).toHaveText(/^[1-5] characters? over the limit$/);
  expect(await counter.evaluate((element) => getComputedStyle(element).color)).not.toBe(near);
  // Nothing typed was cut; the page holds Send back, following the editor's count.
  await expect(box).toHaveText(`${'x'.repeat(224)}${'y'.repeat(61)}`);
  await expect(send).toBeDisabled();

  for (let left = 5; left > 0; left--) {
    await page.keyboard.press('Backspace');
  }
  await expect(shown).toHaveText('280/280');
  await expect(spoken).toHaveText('280 of 280 characters');
  await expect(send).toBeEnabled();
});

test("a tap on the counter's row keeps the text focused, its caret where it was, and a phone's dock", async ({
  page,
  phone,
  press,
}) => {
  await page.goto('./comment.html');
  const composer = page.getByTestId('composer');
  const box = composer.getByRole('textbox', { name: 'Comment' });
  await press(box);
  await page.keyboard.insertText('x'.repeat(250));
  await expect(composer.locator('.zre-counts__limit [aria-hidden="true"]')).toHaveText('250/280');
  for (let back = 0; back < 5; back++) {
    await page.keyboard.press('ArrowLeft');
  }
  const before = await caretOf(page);
  expect(before[1]).toBe(245);
  if (phone) {
    await expect(page.locator('.zre-dock')).toBeVisible();
  }

  // The 26 px right under the last line, where a finger goes to put the caret at the end.
  await press(composer.locator('.zre-counts--shown'));
  await expect(box).toBeFocused();
  expect(await caretOf(page)).toEqual(before);
  if (phone) {
    await expect(page.locator('.zre-dock')).toBeVisible();
  }
});

test('a draft that comes back near the limit shows the counter, and says nothing of it', async ({ page, press }) => {
  await page.goto('./comment.html');
  const composer = page.getByTestId('composer');
  const box = composer.getByRole('textbox', { name: 'Comment' });
  const counter = composer.locator('.zre-counts__limit');
  const spoken = composer.locator('.zre-counts [aria-live="polite"]');

  await press(box);
  // In one go, as a paste puts it: crossed at 250, and said in words once the counter's code is in.
  await page.keyboard.insertText('x'.repeat(250));
  await expect(spoken).toHaveText('250 of 280 characters');
  // Kept once typing pauses (the draft), then the page opened again.
  await page.waitForTimeout(1500);
  await page.reload();

  await expect(box).toHaveText('x'.repeat(250));
  await expect(counter.locator('[aria-hidden="true"]')).toHaveText('250/280');
  // Counted by then: nothing typed, nothing said.
  await page.waitForTimeout(500);
  await expect(spoken).toHaveText('');
});

test('a word composed past the limit comes out whole, and the counter says how far over', async ({
  browserName,
  page,
  press,
}) => {
  test.skip(browserName !== 'chromium', 'compositions are sent through the Chrome DevTools Protocol');
  await page.goto('./comment.html');
  const composer = page.getByTestId('composer');
  const box = composer.getByRole('textbox', { name: 'Comment' });
  const counter = composer.locator('.zre-counts__limit');
  const cdp = await page.context().newCDPSession(page);

  // Two characters short of the 280 allowed.
  await press(box);
  await cdp.send('Input.insertText', { text: 'x'.repeat(278) });
  await expect(counter.locator('[aria-hidden="true"]')).toHaveText('278/280');
  // Composed as Telex types "Việt", going over the limit on its third letter: nothing is cut,
  // the word is not broken off, and the counter follows once it is there.
  for (const text of ['V', 'Vi', 'Vie', 'Viê', 'Việ', 'Việt']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }
  await cdp.send('Input.insertText', { text: 'Việt' });
  await expect(box).toHaveText(`${'x'.repeat(278)}Việt`);
  await expect(counter.locator('[aria-hidden="true"]')).toHaveText('−2');
  await expect(composer.getByRole('button', { name: 'Send' })).toBeDisabled();
});
