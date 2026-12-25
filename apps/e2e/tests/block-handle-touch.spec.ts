import type { Locator, Page } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, test } from './support';

test.skip(
  ({ hasTouch, browserName }) => !hasTouch || browserName !== 'chromium',
  'a finger on a phone, sent through the Chrome DevTools Protocol',
);

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

/** The finger's grip, beside the block the caret is in. */
const grip = (page: Page): Locator => page.locator('.zre-block-rail .zre-block-handle');
const line = (page: Page): Locator => page.locator('.zre-block-line');
const dock = (page: Page): Locator => page.locator('.zre-dock--keyboard');

/** The words of the document's blocks, one a line. */
const blocks = (page: Page): Promise<string[]> =>
  documentEditor(page).evaluate((element) => Array.from(element.children, (child) => child.textContent ?? ''));

interface Finger {
  down: (x: number, y: number) => Promise<void>;
  /** Another finger touches the screen there and is lifted again, while this one stays. */
  another: (x: number, y: number) => Promise<void>;
  /** Goes there in a few steps, a tenth of a second each unless told otherwise. */
  to: (x: number, y: number, msPerStep?: number) => Promise<void>;
  up: () => Promise<void>;
}

/** A finger as the browser itself gets it, so that a page that would scroll under it does. It says its own time. */
async function finger(page: Page): Promise<Finger> {
  const cdp = await page.context().newCDPSession(page);
  let at = { x: 0, y: 0, id: 0 };
  let clock = Date.now() / 1000;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: clock });

  return {
    down: async (x, y) => {
      at = { x, y, id: 0 };
      await send('touchStart', [at]);
    },
    another: async (x, y) => {
      await send('touchStart', [at, { x, y, id: 1 }]);
      clock += 0.3;
      // The protocol lifts the finger it is told of, and all of them where it is told of none.
      await send('touchEnd', [{ x, y, id: 1 }]);
    },
    to: async (x, y, msPerStep = 100) => {
      const from = at;
      for (let step = 1; step <= 5; step += 1) {
        clock += msPerStep / 1000;
        at = { x: from.x + ((x - from.x) * step) / 5, y: from.y + ((y - from.y) * step) / 5, id: 0 };
        await send('touchMove', [at]);
      }
    },
    up: () => send('touchEnd', []).then(() => undefined),
  };
}

/** Puts the caret at the end of a block a third down the screen, clear of the edges where a drag scrolls, and finds its grip. */
async function gripOf(
  page: Page,
  block: Locator,
  press: (target: Locator) => Promise<void>,
): Promise<{ x: number; y: number }> {
  await block.evaluate((element) => {
    element.scrollIntoView({ block: 'start' });
    scrollBy(0, -innerHeight / 3);
  });
  await caretAtEnd(block, press);
  const text = (await block.boundingBox())!;
  // It comes with its code, the first time.
  await expect(async () => {
    const box = (await grip(page).boundingBox())!;
    expect(Math.abs(box.y + 22 - (text.y + Math.min(text.height / 2, 22)))).toBeLessThan(12);
  }).toPass();
  const box = (await grip(page).boundingBox())!;

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const heading = (page: Page): Locator => documentEditor(page).locator('h2', { hasText: /^Text/ });

test('a finger drags the block its caret is in, and the toolbar and the page stay', async ({ page, press }) => {
  const editor = documentEditor(page);
  const quote = editor.locator('blockquote').first();
  await expect(editor).toBeVisible();
  await expect(grip(page)).toHaveCount(0);
  const from = await gripOf(page, heading(page), press);
  // As large as a finger needs, and left of the words.
  const box = (await grip(page).boundingBox())!;
  const words = (await heading(page).boundingBox())!;
  expect([box.width, box.height]).toEqual([44, 44]);
  expect(box.x + box.width).toBeLessThanOrEqual(words.x + 3);

  const before = await blocks(page);
  const scrolled = await page.evaluate(() => scrollY);
  const to = (await quote.boundingBox())!;
  const touch = await finger(page);
  await touch.down(from.x, from.y);
  await touch.to(from.x, to.y + to.height);
  const drawn = (await line(page).boundingBox())!;
  expect(Math.abs(drawn.y - (to.y + to.height))).toBeLessThan(24);
  expect(await blocks(page)).toEqual(before);
  // The page did not go along with the finger.
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  // Another finger on the grip is not the one that drags.
  await touch.another(from.x, from.y);
  await expect(line(page)).toBeVisible();
  await touch.up();

  await expect(line(page)).toHaveCount(0);
  const at = before.indexOf('Text');
  const quoteAt = before.findIndex((text) => text.startsWith('A quote'));
  const moved = [...before.slice(0, at), ...before.slice(at + 1, quoteAt + 1), 'Text', ...before.slice(quoteAt + 1)];
  await expect.poll(() => blocks(page)).toEqual(moved);
  // The caret went with it, and writing goes on: the grip stands beside it there.
  await expect(editor).toBeFocused();
  await expect(dock(page)).toBeVisible();
  await page.keyboard.insertText('!');
  await expect(heading(page)).toHaveText('Text!');
  const there = (await heading(page).boundingBox())!;
  await expect
    .poll(async () => {
      const { y, height } = (await grip(page).boundingBox())!;
      return Math.abs(y + height / 2 - (there.y + there.height / 2));
    })
    .toBeLessThan(12);

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await press(undo);
  await press(undo);
  await expect.poll(() => blocks(page)).toEqual(before);
});

test('let go of where it was, or in passing, the block stays', async ({ page, press }) => {
  const from = await gripOf(page, heading(page), press);
  const before = await blocks(page);
  const touch = await finger(page);
  // Over itself: no line.
  await touch.down(from.x, from.y);
  await touch.to(from.x + 3, from.y + 11);
  await expect(page.locator('.zre-block-shade')).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await touch.up();
  await expect(page.locator('.zre-block-shade')).toHaveCount(0);
  expect(await blocks(page)).toEqual(before);

  // Meant to scroll the page: over in a tenth of a second.
  await touch.down(from.x, from.y);
  await touch.to(from.x, from.y + 200, 20);
  await expect(line(page)).toBeVisible();
  await touch.up();
  await expect(line(page)).toHaveCount(0);
  expect(await blocks(page)).toEqual(before);
});

test('a tap on it is for what is under it: the line beside it, or the box of a to-do', async ({ page, press }) => {
  const editor = documentEditor(page);
  const from = await gripOf(page, heading(page), press);
  const touch = await finger(page);
  await touch.down(from.x, from.y);
  // A finger is never quite still.
  await touch.to(from.x + 3, from.y + 4);
  await touch.up();
  await page.keyboard.insertText('This ');
  await expect(editor.locator('h2', { hasText: 'This Text' })).toBeVisible();
  await expect(editor).toBeFocused();

  const todo = editor.getByRole('checkbox', { name: 'One still to do' });
  await gripOf(page, editor.locator('li', { hasText: 'One still to do' }).locator('p'), press);
  const box = (await todo.locator('xpath=..').boundingBox())!;
  const held = (await grip(page).boundingBox())!;
  // Where the box of the to-do takes a finger, and the grip lies over it.
  const x = held.x + held.width - 6;
  expect(x).toBeGreaterThan(box.x - 6);
  await expect(todo).not.toBeChecked();
  await touch.down(x, box.y + box.height / 2);
  await touch.up();
  await expect(todo).toBeChecked();
});

test('held just above the toolbar it scrolls the page, and lands where the text went to', async ({ page, press }) => {
  const from = await gripOf(page, heading(page), press);
  const bar = (await dock(page).boundingBox())!;
  const scrolled = await page.evaluate(() => scrollY);
  const touch = await finger(page);
  await touch.down(from.x, from.y);
  await touch.to(from.x, bar.y - 12);
  await expect.poll(() => page.evaluate(() => scrollY), { timeout: 10_000 }).toBeGreaterThan(scrolled + 900);
  await touch.to(from.x, bar.y / 2);
  await touch.up();

  const now = await blocks(page);
  expect(now.filter((words) => words === 'Text')).toHaveLength(1);
  expect(now.indexOf('Text')).toBeGreaterThan(8);
  await expect(heading(page)).toBeInViewport();
  // The caret, out of sight on the way, is where it was in it.
  await page.keyboard.insertText('!');
  await expect(heading(page)).toHaveText('Text!');
});

test('it stays on the screen beside a block whose first line has left it', async ({ page, press }) => {
  const paragraph = documentEditor(page).locator('p', { hasText: 'An indented one.' });
  await gripOf(page, paragraph, press);
  await page.keyboard.insertText(' One word after another.'.repeat(90));
  await expect.poll(async () => (await paragraph.boundingBox())!.y).toBeLessThan(-200);
  await expect(grip(page)).toBeInViewport({ ratio: 1 });
  const { y } = (await grip(page).boundingBox())!;
  expect(y).toBeLessThan(80);

  // It is that block which it drags.
  const before = await blocks(page);
  const touch = await finger(page);
  const { x } = (await grip(page).boundingBox())!;
  await touch.down(x + 30, y + 22);
  await touch.to(x + 30, y + 60);
  const shade = (await page.locator('.zre-block-shade').boundingBox())!;
  expect(Math.round(shade.height)).toBe(Math.round((await paragraph.boundingBox())!.height));
  await touch.up();
  expect(await blocks(page)).toEqual(before);
});

test('a word still being composed goes with its block, whole and once', async ({ page, press }) => {
  const editor = documentEditor(page);
  const from = await gripOf(page, heading(page), press);
  const cdp = await page.context().newCDPSession(page);
  for (const text of [' V', ' Vi', ' Viê', ' Việt']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }
  await expect(heading(page)).toHaveText('Text Việt');
  const to = (await editor.locator('blockquote').first().boundingBox())!;
  const touch = await finger(page);
  await touch.down(from.x, from.y);
  await touch.to(from.x, to.y + to.height);
  await touch.up();

  const words = () => blocks(page).then((all) => all.filter((text) => text.startsWith('Text')));
  await expect
    .poll(async () => {
      const all = await blocks(page);
      return all[all.findIndex((text) => text.startsWith('A quote')) + 1];
    })
    .toBe('Text Việt');
  await cdp.send('Input.insertText', { text: ' Nam' });
  await expect
    .poll(words)
    .toEqual(['Text can be bold', 'Text Việt Nam'].map((start) => expect.stringContaining(start)));
  await expect(heading(page)).toHaveText('Text Việt Nam');
  await expect(page.getByTestId('stored-value')).toContainText('Text Việt Nam');
});

test('none where nobody writes, where there is nowhere to go, or in a comment', async ({ page, press }) => {
  const editor = documentEditor(page);
  await gripOf(page, heading(page), press);
  await press(page.getByRole('button', { name: 'Hide keyboard' }));
  await expect(editor).not.toBeFocused();
  await expect(grip(page)).toHaveCount(0);

  // Words of two blocks: neither is the one.
  await gripOf(page, heading(page), press);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(grip(page)).toHaveCount(0);

  // The only block of a note.
  await page.keyboard.press('ControlOrMeta+a');
  await expect(grip(page)).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('One line');
  await expect.poll(() => blocks(page)).toEqual(['One line']);
  await expect(dock(page)).toBeVisible();
  await expect(grip(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('And another');
  await expect(grip(page)).toBeVisible();

  await page.goto('./?profile=comment');
  await press(editor.locator('p').first());
  await expect(dock(page)).toBeVisible();
  await page.waitForTimeout(400);
  await expect(grip(page)).toHaveCount(0);
});
