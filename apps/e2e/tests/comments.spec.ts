import type { Locator, Page } from '@playwright/test';

import { boxOf, caretAtEnd, documentEditor, edges, expect, type Press, putKeyboard, test } from './support';

// The playground keeps the comments on its document for as long as the page is open (apps/playground/src/comments.ts):
// two are there from the start, one of them resolved, and its editor and its read view show the same.
// `?comments=fail` makes whatever is written fail.

const last = (page: Page): Locator => documentEditor(page).locator('p').last();
const marks = (page: Page): Locator => documentEditor(page).locator('.zre-comment');
const list = (page: Page): Locator => page.locator('.zre-comments');
const composer = (page: Page): Locator => list(page).getByRole('textbox');
const send = (page: Page): Locator => list(page).getByRole('button', { name: 'Send', exact: true });

/** Selects the first `length` characters of a line. */
async function select(line: Locator, length: number): Promise<void> {
  await line.evaluate(async (element, count) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() as Text;
    // What reads the selection does so on the selectionchange, and some of it a moment after.
    const read = new Promise((resolve) => {
      document.addEventListener('selectionchange', resolve, { once: true });
      setTimeout(resolve, 500);
    });
    getSelection()!.setBaseAndExtent(text, 0, text, count);
    await read;
  }, length);
}

/** Comments on the first words of the last paragraph: from the toolbar over them with a mouse, from the dock by touch. */
async function begin(page: Page, press: Press, phone: boolean): Promise<void> {
  await caretAtEnd(last(page), press);
  await select(last(page), 'Trình soạn thảo'.length);
  await press(page.locator(phone ? '.zre-dock' : '.zre-bubble').getByRole('button', { name: 'Comment', exact: true }));
  await expect(composer(page)).toBeFocused();
}

/** A page as wide as the editor needs for the comments beside its text. */
async function openWide(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1500, height: 800 });
  await page.goto('./');
  await page.addStyleTag({
    content: 'main { max-width: none !important; } .pg-columns { grid-template-columns: 1fr !important; }',
  });
}

/** Whether all of it is on the screen. */
const seen = (target: Locator): Promise<boolean> =>
  target.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight;
  });

test('selected words are commented on: marked, listed, and in nothing that is stored', async ({
  page,
  phone,
  press,
}) => {
  await page.goto('./');
  await expect(marks(page)).toHaveText(['Everything here can be edited.']);
  await begin(page, press, phone);
  await expect(marks(page).last()).toHaveClass(/zre-comment--current/);
  await expect(send(page)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.type('With VNI too?');
  await press(send(page));

  const thread = list(page).locator('[data-thread]', { hasText: 'With VNI too?' });
  await expect(thread).toHaveAttribute('aria-current', 'true');
  await expect(composer(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText(['Everything here can be edited.', 'Trình soạn thảo']);
  await expect(page.getByTestId('stored-value')).not.toContainText('With VNI too?');
  // The read view shows the same ones.
  await expect(page.getByTestId('read-view').locator('.zdoc-comment')).toHaveText([
    'Everything here can be edited.',
    'Trình soạn thảo',
  ]);

  // Another's: what it is about leads there, out of the sheet.
  await press(list(page).getByRole('button', { name: 'Everything here can be edited.' }));
  await expect(list(page)).toHaveCount(0);
  await expect(marks(page).first()).toHaveClass(/zre-comment--current/);
  await expect.poll(() => seen(marks(page).first())).toBe(true);
});

test('on a phone, what is being written stays between the header and the keyboard', async ({ page, phone, press }) => {
  test.skip(!phone, 'a keyboard on the screen');
  await page.goto('./');
  const screen = page.viewportSize()?.height ?? 0;
  await begin(page, press, phone);
  // The keyboard comes once the field has the focus.
  await putKeyboard(page, 300);
  const sheet = page.getByRole('dialog', { name: 'Comments' });
  const header = sheet.locator('.zre-sheet__header');
  /** Under the header, and above the keyboard. */
  const between = async (target: Locator, keyboard: number): Promise<boolean> => {
    const [[, above = 0], [top = 0, bottom = 0]] = [await edges(header), await edges(target)];
    return top >= above && bottom <= screen - keyboard;
  };
  await expect.poll(() => edges(sheet.locator('.zre-sheet__panel'))).toEqual([0, screen - 300]);
  await expect.poll(() => between(composer(page), 300)).toBe(true);
  await expect.poll(() => between(send(page), 300)).toBe(true);
  await press(list(page).getByRole('button', { name: 'Cancel' }));
  await putKeyboard(page, 0);

  // An answer at the end of the list, where the keyboard is about to be.
  await press(list(page).getByRole('button', { name: 'Resolved (1)' }));
  await press(list(page).getByRole('button', { name: 'Reply' }).last());
  await expect(composer(page)).toBeFocused();
  const low = screen - 380;
  expect(await between(send(page), low)).toBe(false);
  await putKeyboard(page, low);
  await expect.poll(() => between(composer(page), low)).toBe(true);
  await expect.poll(() => between(send(page), low)).toBe(true);
});

test('an answer opens a resolved thread again, and a comment is deleted once that was asked about', async ({
  page,
  press,
}) => {
  await page.goto('./');
  // By touch, the toolbar comes with the text's focus.
  await caretAtEnd(last(page), press);
  await press(page.getByRole('button', { name: 'More options' }).first());
  await press(page.getByRole('button', { name: 'Comments (1)' }));
  await press(list(page).getByRole('button', { name: 'Resolved (1)' }));
  const resolved = list(page).locator('[data-thread="t2"]');
  await expect(resolved).toContainText('Đã thử, chạy tốt.');
  await press(resolved.getByRole('button', { name: 'Reply' }));
  await expect(composer(page)).toBeFocused();
  await page.keyboard.type('Thử lại nhé');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(resolved).toContainText('Thử lại nhé');
  await expect(list(page).getByRole('button', { name: /Resolved/ })).toHaveCount(0);

  await press(resolved.locator('.zre-comments__comment').last().getByRole('button', { name: 'Delete' }));
  const asks = resolved.getByRole('alertdialog');
  await expect(asks).toContainText('Delete this comment?');
  await press(asks.getByRole('button', { name: 'Delete' }));
  await expect(resolved).not.toContainText('Thử lại nhé');
  await expect(resolved).toContainText('Đã thử, chạy tốt.');
});

test('a comment made elsewhere is changed, whatever it ends with', async ({ page, press }) => {
  await page.goto('./?comments=elsewhere');
  await press(page.getByTestId('read-view').locator('.zdoc-comment').first());
  const own = list(page).locator('.zre-comments__comment');
  // A phone gives the focus while the editor is at work on it, which these texts did not outlive.
  for (const end of ['quote', 'picture', 'list']) {
    const comment = own.filter({ hasText: `This ends with a ${end}.` });
    await press(comment.getByRole('button', { name: 'Edit', exact: true }));
    await expect(composer(page)).toBeFocused();
    await expect(composer(page)).toContainText(`This ends with a ${end}.`);
    await expect(list(page).getByRole('alert')).toHaveCount(0);
    await press(list(page).getByRole('button', { name: 'Cancel', exact: true }));
    await expect(composer(page)).toHaveCount(0);
  }
});

test('a passage goes with its words and comes back with them, its comments there all the while', async ({
  page,
  phone,
  press,
}) => {
  await page.goto('./');
  await begin(page, press, phone);
  await page.keyboard.type('About these words');
  await press(send(page));
  await expect(marks(page)).toHaveCount(2);
  await press(page.getByRole('dialog', { name: 'Comments' }).getByRole('button', { name: 'Close', exact: true }));
  await expect(documentEditor(page)).toBeFocused();
  await caretAtEnd(last(page), press);
  await select(last(page), 'Trình soạn thảo'.length);
  await page.keyboard.press('Backspace');
  await expect(marks(page)).toHaveCount(1);
  await press(page.getByRole('button', { name: 'More options' }).first());
  await press(page.getByRole('button', { name: 'Comments (2)' }));
  const thread = list(page).locator('[data-thread]', { hasText: 'About these words' });
  await expect(thread).toContainText('These words are not in the text any more.');
  await press(page.getByRole('dialog', { name: 'Comments' }).getByRole('button', { name: 'Close', exact: true }));

  // The focus is the text's again.
  await expect(documentEditor(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(marks(page)).toHaveText(['Everything here can be edited.', 'Trình soạn thảo']);
});

test('what could not be sent stays, though the list is closed in between', async ({ page, phone, press }) => {
  await page.goto('./?comments=fail');
  await begin(page, press, phone);
  await page.keyboard.type('Keep this');
  await press(send(page));
  await expect(list(page)).toContainText("Couldn't do that. Check your connection and try again.");
  await expect(composer(page)).toHaveText('Keep this');
  // The first Escape is the list's of people, the next one the sheet's.
  await expect(composer(page)).toBeFocused();
  await page.keyboard.type(' @m');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(composer(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list(page)).toHaveCount(0);
  await press(page.getByRole('button', { name: 'More options' }).first());
  await press(page.getByRole('button', { name: 'Comments (1)' }));
  await expect(composer(page)).toHaveText('Keep this @m');
});

test('on the page that only shows the document, words are commented on by a button under them', async ({
  page,
  press,
}) => {
  await page.goto('./');
  const read = page.getByTestId('read-view');
  await expect(read.locator('.zdoc-comment')).toHaveCount(1);
  const line = read.locator('p').last();
  await line.scrollIntoViewIfNeeded();
  await select(line, 'Trình soạn thảo'.length);
  const offer = page.locator('.zre-comments-offer');
  await expect(offer).toHaveText('Comment');
  const box = await boxOf(offer);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await press(offer);
  await expect(composer(page)).toBeFocused();
  await page.keyboard.type('From a reader');
  await press(send(page));
  await expect(read.locator('.zdoc-comment')).toHaveText(['Everything here can be edited.', 'Trình soạn thảo']);
  // Told to the editor beside it.
  await expect(marks(page)).toHaveCount(2);
  await press(page.getByRole('dialog', { name: 'Comments' }).getByRole('button', { name: 'Close', exact: true }));

  // A press on a marked passage opens what was said of it.
  await press(read.locator('.zdoc-comment').first());
  await expect(list(page).locator('[data-thread="t1"]')).toHaveAttribute('aria-current', 'true');
});

test('the button under a word stands on one line, at the edge of the screen too', async ({ page }) => {
  // More words than in English, and only the right half of the room for them.
  await page.goto('./?lang=vi');
  const line = page.getByTestId('read-view').locator('p').last();
  await line.scrollIntoViewIfNeeded();
  await line.evaluate((element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() as Text;
    const words = [...text.data.matchAll(/\S+/g)].map(({ 0: word, index }) => {
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      return range;
    });
    const right = (range: Range) => range.getBoundingClientRect().right;
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(words.reduce((one, other) => (right(other) > right(one) ? other : one)));
  });
  const offer = page.locator('.zre-comments-offer');
  await expect(offer).toHaveText('Bình luận đoạn này');
  const box = await boxOf(offer);
  expect(Math.round(box.height)).toBe(44);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('a copy of commented words takes nothing of the comment along', async ({ page, phone, press }) => {
  test.skip(phone, 'a phone copies from a menu of its own');
  await page.goto('./');
  const passage = page.getByTestId('read-view').locator('.zdoc-comment');
  await expect(passage).toHaveText('Everything here can be edited.');
  await passage.evaluate((element) => getSelection()!.selectAllChildren(element.closest('p')!));
  await page.keyboard.press('ControlOrMeta+c');

  await caretAtEnd(last(page), press);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(last(page)).toContainText('Everything here can be edited.');
  const pasted = await last(page).evaluate((element) => {
    interface Pasted {
      content?: { text?: string; marks?: { type: string }[] }[];
    }
    const { editor } = element.closest<HTMLElement & { editor: { getJSON(): { content: Pasted[] } } }>('.zre__doc')!;
    return editor.getJSON().content.at(-1);
  });
  // Whatever styles the browser writes beside what is copied.
  const words = pasted?.content?.filter(({ text }) => text?.includes('can be edited')) ?? [];
  expect(words.map(({ marks: on = [] }) => on.map(({ type }) => type))).toEqual([[]]);
});

test('beside a wide text the comments stay while it is written in', async ({ page, phone, press }) => {
  test.skip(phone, 'a phone has a sheet');
  await openWide(page);
  await begin(page, press, phone);
  const panel = page.getByRole('complementary', { name: 'Comments' });
  // Both on the screen, though the passage is a long way down.
  await expect.poll(() => seen(composer(page))).toBe(true);
  await expect.poll(() => seen(marks(page).last())).toBe(true);
  await page.keyboard.type('Beside it');
  await press(send(page));
  await expect(panel.locator('[data-thread]', { hasText: 'Beside it' })).toHaveAttribute('aria-current', 'true');

  await caretAtEnd(last(page), press);
  await page.keyboard.type(' More.');
  await expect(last(page)).toContainText('máy tính. More.');
  await expect(panel).toBeVisible();
  await marks(page).first().scrollIntoViewIfNeeded();
  await marks(page).first().click();
  await expect(panel.locator('[data-thread="t1"]')).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Tab');
  await panel.getByRole('button', { name: 'Reply' }).first().focus();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(documentEditor(page)).toBeFocused();
});

test('beside a short text they take their room from it, not from the toolbar', async ({ page, phone, press }) => {
  test.skip(phone, 'a phone has a sheet');
  await openWide(page);
  await caretAtEnd(last(page), press);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Short.');
  await expect(documentEditor(page)).toHaveText('Short.');
  const toolbar = page.locator('.zre', { has: documentEditor(page) }).locator('.zre-dock');
  const before = (await boxOf(toolbar)).height;

  await press(page.getByRole('button', { name: 'More options' }).first());
  await press(page.getByRole('button', { name: 'Comments (1)' }));
  const panel = page.getByRole('complementary', { name: 'Comments' });
  await expect(panel).toBeVisible();
  expect((await boxOf(panel)).height).toBeGreaterThan(400);
  expect((await boxOf(toolbar)).height).toBeCloseTo(before, 0);
});
