import type { Locator, Page } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, test } from './support';

test.skip(({ hasTouch }) => hasTouch, 'dragged with a mouse; for a finger, see block-handle-touch.spec.ts');

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

const handle = (page: Page): Locator => page.locator('.zre-block-handle');
const line = (page: Page): Locator => page.locator('.zre-block-line');

/** Away from the edges of the screen, where a drag scrolls. */
const toMiddle = (block: Locator): Promise<void> =>
  block.evaluate((element) => element.scrollIntoView({ block: 'center' }));

/** Brings the mouse over a block: its handle, beside its first line. */
async function grip(page: Page, block: Locator): Promise<{ x: number; y: number }> {
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 8);
  // The code comes with the mouse's first move over the note, and the handle with the next.
  await expect(async () => {
    await page.mouse.move(box.x + 40 + Math.random() * 4, box.y + 8);
    await expect(handle(page)).toBeVisible({ timeout: 300 });
  }).toPass();
  const grips = (await handle(page).boundingBox())!;
  // Beside that block, left of its words.
  expect(Math.abs(grips.y + grips.height / 2 - (box.y + Math.min(box.height / 2, 14)))).toBeLessThan(14);
  expect(grips.x + grips.width).toBeLessThanOrEqual(box.x + 10);

  return { x: grips.x + grips.width / 2, y: grips.y + grips.height / 2 };
}

/** Drags a block by its handle to a height on the page, and holds it there. */
async function dragTo(page: Page, block: Locator, y: number, x?: number): Promise<void> {
  const from = await grip(page, block);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 6);
  await page.mouse.move(x ?? from.x, y, { steps: 6 });
  await expect(line(page)).toBeVisible();
}

/** Until the editor has drawn what the mouse's last move asked for: it reads the place once a frame. */
const twoFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(drawn, 0)))),
  );

/** The words of the document's blocks, one a line. */
const blocks = (page: Page): Promise<string[]> =>
  documentEditor(page).evaluate((element) => Array.from(element.children, (child) => child.textContent ?? ''));

test('a block is dragged to between two others, and one Undo takes it back', async ({ page }) => {
  const editor = documentEditor(page);
  const heading = editor.locator('h2', { hasText: 'Text' }).first();
  const quote = editor.locator('blockquote').first();
  const before = await blocks(page);
  await toMiddle(heading);
  const box = (await quote.boundingBox())!;
  await dragTo(page, heading, box.y + box.height);
  // Under the quote, across the text's whole width.
  const drawn = (await line(page).boundingBox())!;
  const text = (await editor.boundingBox())!;
  // In the middle of the room above the next heading.
  expect(Math.abs(drawn.y - (box.y + box.height))).toBeLessThan(24);
  expect(drawn.width).toBeGreaterThan(text.width * 0.8);
  expect(await blocks(page)).toEqual(before);
  await page.mouse.up();

  await expect(line(page)).toHaveCount(0);
  const at = before.indexOf('Text');
  const quoteAt = before.findIndex((words) => words.startsWith('A quote'));
  const moved = [...before.slice(0, at), ...before.slice(at + 1, quoteAt + 1), 'Text', ...before.slice(quoteAt + 1)];
  await expect.poll(() => blocks(page)).toEqual(moved);
  // At once, though nobody had been in the text before; the page stays with the block.
  const scrolled = await page.evaluate(() => scrollY);
  expect(scrolled).toBeGreaterThan(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => blocks(page)).toEqual(before);
  await twoFrames(page);
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
});

test('let go of close to where it was, a block stays', async ({ page }) => {
  const heading = documentEditor(page).locator('h2', { hasText: 'Text' }).first();
  const before = await blocks(page);
  await toMiddle(heading);
  const from = await grip(page, heading);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 2, from.y + 9, { steps: 3 });
  await expect(page.locator('.zre-block-shade')).toBeVisible();
  // Nothing says it would go anywhere, and it does not.
  await expect(line(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('.zre-block-shade')).toHaveCount(0);
  expect(await blocks(page)).toEqual(before);
});

test('a caret in sight stays where it is, one out of sight goes with the block', async ({ page, press }) => {
  const editor = documentEditor(page);
  const heading = editor.locator('h2', { hasText: 'Text' }).first();
  const quote = editor.locator('blockquote').first();
  const caretIn = (block: Locator) =>
    block.evaluate((element) => element.contains(getSelection()?.anchorNode ?? null) && getSelection()!.isCollapsed);
  const drag = async () => {
    const { y, height } = (await quote.boundingBox())!;
    await dragTo(page, heading, y + height);
    await page.mouse.up();
    await expect(line(page)).toHaveCount(0);
  };
  // Somebody writes on where they were.
  await toMiddle(heading);
  await caretAtEnd(quote.locator('p').first(), press);
  await drag();
  expect(await caretIn(quote)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');

  // At the top of the note, the page scrolled on from there since, the block clear of the screen's edge.
  await caretAtEnd(editor.locator('h1').first(), press);
  await heading.evaluate((element) => {
    element.scrollIntoView({ block: 'start' });
    scrollBy(0, -100);
  });
  await expect(editor.locator('h1').first()).not.toBeInViewport();
  await drag();
  expect(await caretIn(heading)).toBe(true);
  const scrolled = await page.evaluate(() => scrollY);
  await page.keyboard.press('ControlOrMeta+z');
  await twoFrames(page);
  expect(await caretIn(heading)).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
});

test('a to-do goes to another place in its list, and into another list', async ({ page }) => {
  const editor = documentEditor(page);
  const tasks = editor.locator('ul[data-type="taskList"]').first().locator(':scope > li');
  const words = () => tasks.evaluateAll((items) => items.map((item) => item.querySelector('p')?.textContent ?? ''));
  const before = await words();
  expect(before.length).toBeGreaterThan(1);
  await toMiddle(tasks.first());
  const last = (await tasks.last().boundingBox())!;
  await dragTo(page, tasks.first(), last.y + last.height);
  await page.mouse.up();

  await expect.poll(words).toEqual([...before.slice(1), before[0]]);
});

test('Escape calls it off, and a click selects the block', async ({ page }) => {
  const editor = documentEditor(page);
  const heading = editor.locator('h2', { hasText: 'Text' }).first();
  const before = await blocks(page);
  await toMiddle(heading);
  const quote = (await editor.locator('blockquote').first().boundingBox())!;
  await dragTo(page, heading, quote.y + quote.height);
  await page.keyboard.press('Escape');
  await expect(line(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await blocks(page)).toEqual(before);

  const at = await grip(page, heading);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Text');
  await expect(editor).toBeFocused();
});

test('held at the edge of the screen, it scrolls, and lands where the text went to', async ({ page }) => {
  const editor = documentEditor(page);
  const heading = editor.locator('h2', { hasText: 'Text' }).first();
  await toMiddle(heading);
  await dragTo(page, heading, page.viewportSize()!.height - 6);
  await expect.poll(() => page.evaluate(() => scrollY), { timeout: 10_000 }).toBeGreaterThan(1200);
  await page.mouse.move(400, page.viewportSize()!.height / 2);
  await page.mouse.up();

  const now = await blocks(page);
  expect(now.filter((words) => words === 'Text')).toHaveLength(1);
  expect(now.indexOf('Text')).toBeGreaterThan(8);
  // Where it was let go of is where it is seen.
  await expect(editor.locator('h2', { hasText: /^Text$/ })).toBeInViewport();
});

test('none for a mouse on a bar that lies over the text', async ({ page }) => {
  const editor = documentEditor(page);
  await editor.locator('p').first().click();
  await grip(page, editor.locator('p').first());
  await page.keyboard.press('ControlOrMeta+f');
  const find = page.getByRole('search');
  await expect(find).toBeVisible();
  await toMiddle(editor.locator('blockquote').first());
  const bar = (await find.boundingBox())!;
  expect((await editor.boundingBox())!.y).toBeLessThan(bar.y);
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await twoFrames(page);
  await expect(handle(page)).toHaveCount(0);
  // Back over the text, it is there again.
  await grip(page, editor.locator('blockquote').first());
});

test('none as a sheet opens from the toolbar, and the text stays where it is, under a toolbar out of reach', async ({
  page,
}) => {
  const editor = documentEditor(page);
  await editor.locator('p').first().click();
  await grip(page, editor.locator('p').first());
  const top = (await editor.boundingBox())!.y;
  const insert = page.getByRole('button', { name: 'Insert', exact: true });
  await insert.hover();
  await expect(handle(page)).toHaveCount(0);
  // The mouse moves and presses within one frame, as a quick hand's does; then every frame is looked at.
  const framesWithOne = await insert.evaluate(async (button: HTMLElement) => {
    const box = button.getBoundingClientRect();
    const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
    button.dispatchEvent(new PointerEvent('pointermove', { ...at, pointerType: 'mouse', bubbles: true }));
    button.click();
    let frames = 0;
    for (let frame = 0; frame < 20; frame += 1) {
      await new Promise((next) => requestAnimationFrame(next));
      frames += document.querySelectorAll('.zre-block-handle').length;
    }
    return frames;
  });
  const sheet = page.getByRole('dialog', { name: 'Insert' });
  await expect(sheet).toBeVisible();
  expect((await editor.boundingBox())!.y).toBe(top);
  expect(framesWithOne).toBe(0);
  const outOfReach = () => page.locator('.zre-dock').evaluate((bar: HTMLElement) => bar.inert);
  expect(await outOfReach()).toBe(true);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect.poll(outOfReach).toBe(false);
  expect((await editor.boundingBox())!.y).toBe(top);
});

test('a comment has none, nor a note that takes no edits', async ({ page }) => {
  await page.goto('./?readonly=1');
  const text = (await documentEditor(page).locator('p').first().boundingBox())!;
  for (let at = 0; at < 6; at += 1) {
    await page.mouse.move(text.x + 20 + at, text.y + 6);
    await page.waitForTimeout(60);
  }
  await expect(handle(page)).toHaveCount(0);

  await page.goto('./?profile=comment');
  const other = (await documentEditor(page).locator('p').first().boundingBox())!;
  for (let at = 0; at < 6; at += 1) {
    await page.mouse.move(other.x + 20 + at, other.y + 6);
    await page.waitForTimeout(60);
  }
  await expect(handle(page)).toHaveCount(0);
});
