import type { Locator, Page } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, newLineAfter, type Press, test } from './support';

// AI help on the playground, whose AI is scripted (apps/playground/src/host.ts) and sends nothing
// anywhere: Make it shorter keeps each paragraph's first sentence, Summarise says "In short:" and
// the first sentence. `?ai=pictures` in the address adds pictures the note did not hold to the next
// answer, and `?ai=busy` or `?ai=off` makes the next run fail as a host's server would, with the
// host's own words.

/** The tour's first paragraph, as it reads. */
const FIRST =
  'Everything here can be edited. Select text for the toolbar, type / on an empty line for every block, @ to mention someone and : for emoji. On a phone, the toolbar docks on the keyboard.';

const firstParagraph = (page: Page): Locator =>
  documentEditor(page).locator('p', { hasText: 'Everything here can be edited.' });
const lastParagraph = (page: Page): Locator => documentEditor(page).locator('p', { hasText: 'Trình soạn thảo' });
const sheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Write with AI' });
const dockAi = (page: Page): Locator =>
  page.locator('.zre-dock').getByRole('button', { name: 'Write with AI', exact: true });

/**
 * Selects all of `block`'s text and opens AI help on it: with a mouse a triple click and the
 * toolbar over the selection; on a phone the selection set as a long press leaves it, and the
 * dock's button.
 */
async function aiOnSelection(page: Page, block: Locator, phone: boolean, press: Press): Promise<void> {
  if (!phone) {
    await block.click({ clickCount: 3 });
    await press(
      page
        .getByRole('toolbar', { name: 'Format selection' })
        .getByRole('button', { name: 'Write with AI', exact: true }),
    );
    return;
  }
  await press(block);
  // A tap moves the caret a moment after the finger lifts: wait for it, or it lands after ours.
  await expect.poll(() => block.evaluate((element) => element.contains(getSelection()?.anchorNode ?? null))).toBe(true);
  await block.evaluate(async (element) => {
    // The editor reads the new selection on the selectionchange.
    const read = new Promise((resolve) => {
      document.addEventListener('selectionchange', resolve, { once: true });
      setTimeout(resolve, 500);
    });
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    await read;
  });
  await press(dockAi(page));
}

test('a selection made shorter replaces the text, and Undo brings it back', async ({ page, phone, press }) => {
  await page.goto('./');
  const paragraph = firstParagraph(page);
  await expect(paragraph).toHaveText(FIRST);

  await aiOnSelection(page, paragraph, phone, press);
  const ai = sheet(page);
  // What would be sent, and that nothing is yet.
  await expect(ai).toContainText('The selection: ');
  await expect(ai).toContainText('Nothing is sent until you choose an action.');
  await press(ai.getByRole('button', { name: 'Make it shorter' }));

  await expect(ai.getByRole('region', { name: 'The answer' })).toHaveText('Everything here can be edited.');
  await press(ai.getByRole('button', { name: 'Replace', exact: true }));
  await expect(ai).toBeHidden();
  await expect(paragraph).toHaveText('Everything here can be edited.');
  await expect(page.locator('.zre__notice')).toHaveText('Text replaced.');

  // Undo beside the notice, or on a phone in the bar by the thumb: one step, the text as it was.
  await press(page.locator(phone ? '.zre-undo-bar .zre-undo' : '.zre__notices .zre-undo'));
  await expect(paragraph).toHaveText(FIRST);
  await expect(page.locator('.zre__notice')).toHaveText('Action undone.');
});

test('the whole note summarised goes in below it', async ({ page, phone, press }) => {
  await page.goto('./');
  const last = lastParagraph(page);
  if (phone) {
    // Nothing selected: the dock's button works on the whole note.
    await caretAtEnd(last, press);
    await press(dockAi(page));
  } else {
    // "/" on a new line, then AI help: the whole note, "/ai" gone.
    await newLineAfter(last, press);
    await page.keyboard.type('/ai');
    await press(page.getByRole('listbox', { name: 'Blocks' }).getByRole('option', { name: 'Write with AI' }));
  }

  const ai = sheet(page);
  await expect(ai).toContainText('The whole text: ');
  await press(ai.getByRole('button', { name: 'Summarise' }));
  await expect(ai.getByRole('region', { name: 'The answer' })).toHaveText('In short: Everything here can be edited.');
  await press(ai.getByRole('button', { name: 'Insert below' }));
  await expect(ai).toBeHidden();

  // Right after the note's last words, which stay as they were.
  const editor = documentEditor(page);
  await expect(editor.locator('p:has-text("Trình soạn thảo") + p')).toHaveText(
    'In short: Everything here can be edited.',
  );
  await expect(editor).not.toContainText('/ai');
  await expect(page.locator('.zre__notice')).toHaveText('Text inserted.');
});

test("a busy host's words show as they are, with Retry off while it asks to wait, and when that ends", async ({
  page,
  phone,
  press,
}) => {
  await page.goto('./?ai=busy');
  await aiOnSelection(page, firstParagraph(page), phone, press);
  const ai = sheet(page);
  await press(ai.getByRole('button', { name: 'Make it shorter' }));

  await expect(ai.getByRole('alert')).toHaveText("You've asked this playground's AI a lot just now.");
  // The host's words take the reason's place, never the time's: the sheet says it in a line of its own.
  const retry = ai.getByRole('button', { name: 'Retry' });
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await expect(retry).toHaveAccessibleDescription('You can try again in a moment.');
  await expect(firstParagraph(page)).toHaveText(FIRST);
});

test('an answer with pictures the note did not hold draws none and puts none in: nothing asks for them', async ({
  page,
  phone,
  press,
}) => {
  // Every request for either picture: one at another site's address, with the note's words in it, and
  // one by a reference at an address of the page's own. None should go.
  const asked: string[] = [];
  await page.route(/pictures\.example|\/files\/notes\.png/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ status: 204 });
  });
  await page.goto('./?ai=pictures');
  await aiOnSelection(page, firstParagraph(page), phone, press);
  const ai = sheet(page);
  await press(ai.getByRole('button', { name: 'Make it shorter' }));

  const answer = ai.getByRole('region', { name: 'The answer' });
  await expect(answer).toContainText('Everything here can be edited.');
  await expect(answer.locator('img')).toHaveCount(0);
  expect(asked).toEqual([]);

  await press(ai.getByRole('button', { name: 'Insert below' }));
  await expect(ai).toBeHidden();
  const editor = documentEditor(page);
  await expect(editor.locator('p:has-text("the toolbar docks on the keyboard.") + p')).toHaveText(
    'Everything here can be edited.',
  );
  await expect(editor.locator('img[src*="pictures.example"], img[src*="notes.png"]')).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("AI help switched off says so in the host's words, with no Retry", async ({ page, phone, press }) => {
  await page.goto('./?ai=off');
  await aiOnSelection(page, firstParagraph(page), phone, press);
  const ai = sheet(page);
  await press(ai.getByRole('button', { name: 'Make it shorter' }));

  await expect(ai.getByRole('alert')).toHaveText('Write with AI is turned off on this playground.');
  await expect(ai.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await expect(firstParagraph(page)).toHaveText(FIRST);
});

test("the sheet's body takes focus with no ring round it, as it is no control", async ({ page, phone, press }) => {
  await page.goto('./');
  // With a mouse, focus comes from the text, where it counts as the keyboard's: no ring all the same.
  await aiOnSelection(page, firstParagraph(page), phone, press);
  // The sheet's own view, once its code is in: the frame shown while it loads has a body of its own.
  await expect(sheet(page)).toContainText('Nothing is sent until you choose an action.');

  const body = sheet(page).locator('.zre-ai__body');
  await expect(body).toBeFocused();
  expect(await body.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('none');
});

test("the playground's AI switch fits a screen 360 px wide, with nothing to scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('./');

  const next = page.getByLabel('Next AI answer');
  await expect(next).toBeVisible();
  expect(await next.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(360);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
});
