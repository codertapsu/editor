import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, newLineAfter, type Press, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

// The sample's last heading: the paste goes on a new line right after it.
const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });

/** Markdown as another app copies it: plain text, its lines apart. */
const PASTED = '# Weekly plan\n\n- Write the report\n- Call the bank';

/**
 * A paste of plain text into the editor, as a browser sends one from an app
 * that puts no HTML beside its text: a paste event whose DataTransfer holds
 * text/plain alone. A browser whose ClipboardEvent takes no clipboardData
 * gets it on the event itself, where ProseMirror reads it.
 */
async function pasteText(editor: Locator, text: string): Promise<void> {
  await editor.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    if (event.clipboardData !== data) {
      Object.defineProperty(event, 'clipboardData', { value: data });
    }
    element.dispatchEvent(event);
  }, text);
}

test('pasted Markdown takes its structure, and Undo leaves the text as it was pasted', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  await newLineAfter(lastHeading(page), press);
  await pasteText(editor, PASTED);

  // Once the page's Markdown has loaded: a heading and a list, in place of the lines pasted.
  const heading = editor.getByRole('heading', { level: 1, name: 'Weekly plan' });
  await expect(heading).toBeVisible();
  await expect(editor.locator('ul > li', { hasText: 'report' })).toHaveText('Write the report');
  await expect(editor.locator('ul > li', { hasText: 'bank' })).toHaveText('Call the bank');
  await expect(page.locator('.zre__notice')).toHaveText('Pasted as Markdown.');

  // Undo beside the notice, or on a phone in the bar by the thumb: the text as pasted, a line each.
  await press(page.locator(phone ? '.zre-undo-bar .zre-undo' : '.zre__notices .zre-undo'));
  await expect(page.locator('.zre__notice')).toHaveText('Action undone.');
  await expect(heading).toHaveCount(0);
  for (const line of ['# Weekly plan', '- Write the report', '- Call the bank']) {
    await expect(editor.locator('p', { hasText: line })).toHaveText(line);
  }
});

/**
 * The page's clipboard, stubbed: what the editor writes to it is kept for
 * the test (`copiedMarkdown`), whether as text or as a ClipboardItem whose
 * text is still to come, the way Copy writes it when chosen before
 * Markdown is in. `clipboardWrites` counts the writes as they are made,
 * before any such text has come.
 */
async function stubClipboard(page: Page): Promise<void> {
  await page.evaluate(() => {
    const copied: string[] = [];
    const writes = { count: 0 };
    Object.defineProperty(window, 'copiedMarkdown', { value: copied });
    Object.defineProperty(window, 'clipboardWrites', { value: writes });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          writes.count++;
          copied.push(text);
          return Promise.resolve();
        },
        write: async (items: ClipboardItem[]) => {
          writes.count++;
          for (const item of items) {
            copied.push(await (await item.getType('text/plain')).text());
          }
        },
      },
    });
  });
}

const copiedMarkdown = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { copiedMarkdown: string[] }).copiedMarkdown);

/** Opens More options, as this device's user would. */
async function openMore(page: Page, phone: boolean, press: Press): Promise<Locator> {
  // On a phone the dock, and More options with it, comes with the caret.
  if (phone) {
    await press(documentEditor(page).locator('p').first());
  }
  await press(page.getByRole('button', { name: 'More options', exact: true }));

  return page.getByRole('dialog', { name: 'More options' });
}

test('Copy as Markdown puts the note on the clipboard, each chip as its name', async ({ page, phone, press }) => {
  await stubClipboard(page);
  const more = await openMore(page, phone, press);
  // Beside it, the note as a file: downloaded with a mouse, shared by touch.
  await expect(more.getByRole('button', { name: phone ? 'Share as Markdown' : 'Download as Markdown' })).toBeVisible();
  await press(more.getByRole('button', { name: 'Copy as Markdown' }));
  await expect(page.locator('.zre__notice')).toHaveText('Copied as Markdown.');

  const copied = await copiedMarkdown(page);
  expect(copied).toHaveLength(1);
  expect(copied[0]).toMatch(/^# A tour of the editor\n\nEverything here can be edited\. /);
  // A chip as a reader sees it: a link to kind:id would lead nowhere outside the app.
  expect(copied[0]).toContain('@Mai Võ');
  expect(copied[0]).not.toContain('(user:mai)');
});

test('Copy as Markdown chosen before Markdown is in writes the clipboard inside the tap', async ({
  page,
  phone,
  press,
}) => {
  await stubClipboard(page);
  // Markdown's actions held back until after the tap, as on a slow connection.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/markdown-actions-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  const more = await openMore(page, phone, press);
  await press(more.getByRole('button', { name: 'Copy as Markdown' }));

  // The clipboard is written in the tap, as some browsers allow it only there, the note's text to come.
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { clipboardWrites: { count: number } }).clipboardWrites.count),
    )
    .toBe(1);
  await expect(page.locator('.zre__notice')).toBeEmpty();
  expect(await copiedMarkdown(page)).toHaveLength(0);

  release();
  await expect(page.locator('.zre__notice')).toHaveText('Copied as Markdown.');
  const copied = await copiedMarkdown(page);
  expect(copied).toHaveLength(1);
  expect(copied[0]).toMatch(/^# A tour of the editor\n\nEverything here can be edited\. /);
});
