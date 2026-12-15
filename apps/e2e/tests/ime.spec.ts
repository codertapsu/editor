import type { CDPSession, Page } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, newLineAfter, test } from './support';

// A phone keyboard sends no keys as it types: Telex and VNI compose each word in place, then commit
// it. Chromium takes the same compositions through the DevTools Protocol.
test.beforeEach(async ({ browserName, page }) => {
  test.skip(browserName !== 'chromium', 'compositions are sent through the Chrome DevTools Protocol');
  await page.goto('./');
});

/** What a Telex keyboard shows as each word is typed, letter by letter; the last is the word. */
const TELEX: Readonly<Record<string, readonly string[]>> = {
  Tiếng: ['T', 'Ti', 'Tie', 'Tiê', 'Tiên', 'Tiêng', 'Tiếng'],
  Việt: ['V', 'Vi', 'Vie', 'Viê', 'Việ', 'Việt'],
  có: ['c', 'co', 'có'],
  dấu: ['d', 'da', 'dâ', 'dâu', 'dấu'],
  mai: ['m', 'ma', 'mai'],
};

/** Text a keyboard commits without composing it: a space, a symbol. */
const commit = (cdp: CDPSession, text: string) => cdp.send('Input.insertText', { text });

/** Composes each word as Telex does, committing it, with a space between words. */
async function typeTelex(cdp: CDPSession, words: readonly string[]): Promise<void> {
  for (const [index, word] of words.entries()) {
    if (index > 0) {
      await commit(cdp, ' ');
    }
    for (const text of TELEX[word] ?? []) {
      await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    }
    await commit(cdp, word);
  }
}

const SENTENCE = ['Tiếng', 'Việt', 'có', 'dấu'];
const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });

test('Telex words come out whole in a paragraph, a list and a table cell', async ({ page, press }) => {
  const cdp = await page.context().newCDPSession(page);
  const editor = documentEditor(page);

  await newLineAfter(lastHeading(page), press);
  await typeTelex(cdp, SENTENCE);
  await expect(editor.locator('p', { hasText: 'Tiếng Việt có dấu' })).toHaveText('Tiếng Việt có dấu');

  // A list, started by its shortcut as the keyboard commits it.
  await page.keyboard.press('Enter');
  await commit(cdp, '-');
  await commit(cdp, ' ');
  await typeTelex(cdp, SENTENCE);
  await expect(editor.locator('ul > li', { hasText: 'Tiếng Việt có dấu' })).toHaveText('Tiếng Việt có dấu');

  const cell = editor.locator('td', { hasText: 'On the keyboard' });
  await caretAtEnd(cell.locator('p'), press);
  await commit(cdp, ' ');
  await typeTelex(cdp, ['Việt']);
  await expect(cell).toHaveText('On the keyboard Việt');

  await expect(page.getByTestId('stored-value')).toContainText('<p>Tiếng Việt có dấu</p>');
  await expect(page.getByTestId('stored-value')).toContainText('On the keyboard Việt');
});

test('a mention list opens on composed text', async ({ page, press }) => {
  const cdp = await page.context().newCDPSession(page);
  const editor = documentEditor(page);
  const mai = editor.locator('[data-type="mention"][data-mention-id="mai"]');
  await expect(mai).toHaveCount(1);

  await newLineAfter(lastHeading(page), press);
  await typeTelex(cdp, ['Việt']);
  await commit(cdp, ' ');
  await commit(cdp, '@');
  await typeTelex(cdp, ['mai']);
  const people = page.getByRole('listbox', { name: 'Mention someone' });
  await press(people.getByRole('option', { name: /Mai Võ/ }));
  await expect(people).toBeHidden();
  await expect(mai).toHaveCount(2);
  await expect(mai.last().locator('xpath=..')).toHaveText(/^Việt @Mai Võ\s*$/);
});
