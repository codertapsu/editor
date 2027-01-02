import type { Page } from '@playwright/test';

import { caretAtEnd, documentEditor, expect, newLineAfter, png, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

// The sample's last heading: new lines go right after it.
const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });

test('draws every block of the sample, in the editor and in the read view', async ({ page }) => {
  const editor = documentEditor(page);
  const read = page.getByTestId('read-view');
  await expect(editor.locator('h1')).toHaveText('A tour of the editor');
  await expect(read.locator('h1')).toHaveText('A tour of the editor');
  // Each block as the editor draws it, then as the read view does.
  const blocks: readonly (readonly [string, string])[] = [
    ['.zre-contents', 'nav.zdoc-toc'],
    ['blockquote', 'blockquote.zdoc-quote'],
    ['ul[data-type="taskList"]', 'ul.zdoc-tasks'],
    ['div[data-type="callout"]', '.zdoc-callout--info'],
    ['div[data-type="details"]', 'details.zdoc-details'],
    ['pre', 'pre.zdoc-code'],
    ['hr', 'hr.zdoc-rule--dashed'],
    ['.zre-table table', '.zdoc-table table'],
    ['.zre-media--image img', 'img.zdoc-image'],
    ['a[data-type="file"]', '.zdoc-file-row'],
    ['.zre-embed', '.zdoc-embed-row'],
    ['div[data-type="tabs"]', '.zdoc-tabs'],
    ['ol[data-type="steps"]', 'ol.zdoc-steps'],
    ['.zre-slider', '.zdoc-carousel'],
  ];
  for (const [editing, reading] of blocks) {
    await expect(editor.locator(editing).first(), editing).toBeAttached();
    await expect(read.locator(reading).first(), reading).toBeAttached();
  }
  // The read view's interactive parts load on demand.
  await expect(read.locator('.zdoc-tabs--wired')).toBeAttached();
  await expect(read.locator('.zdoc-carousel--wired')).toBeAttached();
  // The pictures come from under the page's own path. In the read view each is a button, which opens it full screen.
  // The editor's load as they come near the screen.
  const mountains = editor.getByRole('img', { name: 'Mountains at dawn' });
  await mountains.scrollIntoViewIfNeeded();
  await expect(mountains).toHaveJSProperty('naturalWidth', 1200);
  await expect(read.getByRole('button', { name: 'Mountains at dawn' })).toHaveJSProperty('naturalWidth', 1200);
});

test('typing reaches the stored value and the read view', async ({ page, press }) => {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Typed by a test.');
  await expect(page.getByTestId('stored-value')).toContainText('<p>Typed by a test.</p>');
  await expect(page.getByTestId('read-view').getByText('Typed by a test.')).toBeVisible();
});

test('typed shortcuts make blocks and marks', async ({ page, press }) => {
  const editor = documentEditor(page);
  // What is typed on a new line, the text it leaves, and what holds that text.
  const shortcuts: readonly { typed: string; text: string; makes: string }[] = [
    { typed: '### Typed heading', text: 'Typed heading', makes: 'h3' },
    { typed: '- Typed bullet', text: 'Typed bullet', makes: 'ul > li' },
    { typed: '1. Typed number', text: 'Typed number', makes: 'ol > li' },
    { typed: '[ ] Typed to-do', text: 'Typed to-do', makes: 'ul[data-type="taskList"] > li' },
    { typed: '> Typed quote', text: 'Typed quote', makes: 'blockquote' },
    { typed: '``` const typed = true;', text: 'const typed = true;', makes: 'pre' },
    { typed: 'Some **typed bold**', text: 'typed bold', makes: 'strong' },
    { typed: 'Some ~~typed strike~~', text: 'typed strike', makes: 's' },
    { typed: 'Some `typed code`', text: 'typed code', makes: 'code' },
    { typed: 'Some ==typed highlight==', text: 'typed highlight', makes: 'mark' },
  ];
  for (const { typed, text, makes } of shortcuts) {
    await newLineAfter(lastHeading(page), press);
    await page.keyboard.type(typed);
    await expect(editor.locator(makes, { hasText: text }), typed).toHaveText(text);
  }
});

test("Beautify formats a code block with the page's formatter, in a language it takes", async ({
  page,
  press,
  phone,
}) => {
  const editor = documentEditor(page);
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('``` const a={b:1}');
  const block = editor.locator('pre', { hasText: 'const a' });
  await expect(block).toHaveText('const a={b:1}');
  await press(page.getByRole('button', { name: 'Code block options' }));
  // Plain text is no language the formatter takes.
  await expect(page.getByRole('button', { name: 'Beautify code' })).toHaveCount(0);
  await press(page.getByRole('button', { name: 'Language: Plain text' }));
  await press(
    page.getByRole('dialog', { name: 'Code language' }).getByRole('button', { name: 'JavaScript', exact: true }),
  );
  // Over the keyboard the dock comes back on its text row, as after every sheet; above the text it stayed as it was.
  if (phone) {
    await press(page.getByRole('button', { name: 'Code block options' }));
  }
  await expect(page.getByRole('button', { name: 'Language: JavaScript' })).toBeVisible();
  await press(page.getByRole('button', { name: 'Beautify code' }));
  await expect(block).toHaveText('const a = { b: 1 };');
  await expect(page.getByTestId('stored-value')).toContainText('const a = { b: 1 };');
});

test('keys set marks', async ({ page, phone, press }) => {
  test.skip(phone, 'a phone keyboard has no shortcut keys');
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Plain, then bold, italic, underlined');
  const line = documentEditor(page).locator('p', { hasText: 'Plain, then' });
  const select = async (characters: number) => {
    for (let count = 0; count < characters; count++) {
      await page.keyboard.press('Shift+ArrowLeft');
    }
  };
  await select('underlined'.length);
  await page.keyboard.press('ControlOrMeta+u');
  await expect(line.locator('u')).toHaveText('underlined');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await select('italic'.length);
  await page.keyboard.press('ControlOrMeta+i');
  await expect(line.locator('em')).toHaveText('italic');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await select('bold'.length);
  await page.keyboard.press('ControlOrMeta+b');
  await expect(line.locator('strong')).toHaveText('bold');
});

test('the "/" menu inserts a block', async ({ page, phone, press }) => {
  test.skip(phone, 'the "/" menu is for the mouse and keyboard');
  const editor = documentEditor(page);
  await expect(editor.locator('div[data-type="callout"]')).toHaveCount(1);
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('/call');
  const menu = page.getByRole('listbox', { name: 'Blocks' });
  await expect(menu.getByRole('option')).toHaveCount(1);
  await expect(menu.getByRole('option')).toContainText('Callout');
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(editor.locator('div[data-type="callout"]')).toHaveCount(2);
});

test('@ mentions a person from the list', async ({ page, press }) => {
  const editor = documentEditor(page);
  const mai = editor.locator('[data-type="mention"][data-mention-id="mai"]');
  await expect(mai).toHaveCount(1);
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Ask @mai');
  const people = page.getByRole('listbox', { name: 'Mention someone' });
  await press(people.getByRole('option', { name: /Mai Võ/ }));
  await expect(people).toBeHidden();
  await expect(mai).toHaveCount(2);
  await expect(mai.last()).toHaveText('@Mai Võ');
  await expect(editor).toBeFocused();
});

test('someone who cannot open the page is offered a way in, in sight wherever the text ends', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  // Near the top of a text several screens long.
  await newLineAfter(editor.locator('h2').first(), press);
  await page.keyboard.type('Ask @hana');
  const option = page.getByRole('option', { name: 'Hana Sato' });
  await expect(option).toContainText('Not shared with yet');
  await press(option);
  await expect(editor.locator('[data-type="mention"]', { hasText: 'Hana Sato' })).toBeVisible();

  const offer = page.locator(phone ? '.zre-undo-bar' : '.zre__notices');
  await expect(offer).toContainText("Hana Sato can't open this yet.");
  await expect(offer).toBeInViewport({ ratio: 1 });
  await page.keyboard.type('about it');
  await press(offer.locator('.zre-undo'));
  await expect(page.locator('.zre__notice')).toHaveText('An app would share it with Hana Sato now.');
  // A press on it moves no focus: typing goes on where it was.
  await page.keyboard.type(', please');
  await expect(editor.locator('p', { hasText: 'Hana Sato about it, please' })).toBeVisible();
});

test('a picture uploads to this origin and is there after a reload', async ({ page, press }) => {
  const uploaded = 'img[src*="/editor/uploads/"]';
  await caretAtEnd(documentEditor(page).locator('p').last(), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  const sheet = page.getByRole('dialog', { name: 'Insert' });
  const chooser = page.waitForEvent('filechooser');
  await press(sheet.getByRole('button', { name: 'Image From your photos or camera' }));
  await (await chooser).setFiles({ name: 'ảnh đỏ.png', mimeType: 'image/png', buffer: png(64, 48, [220, 38, 38]) });
  await expect(sheet).toBeHidden();
  await expect(documentEditor(page).locator(uploaded)).toHaveJSProperty('naturalWidth', 64);
  await expect(page.getByTestId('stored-value')).toContainText('/editor/uploads/');
  await expect(page.getByTestId('read-view').locator(uploaded)).toHaveJSProperty('naturalWidth', 64);
  await page.reload();
  // It loads once it comes near the screen.
  await documentEditor(page).locator(uploaded).scrollIntoViewIfNeeded();
  await expect(documentEditor(page).locator(uploaded)).toHaveJSProperty('naturalWidth', 64);
});

test('read-only stops editing and puts the toolbar away', async ({ page, press }) => {
  const editor = documentEditor(page);
  await page.getByRole('checkbox', { name: 'Read-only' }).check();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await press(editor.locator('p').first());
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toBeHidden();
  await expect(page).toHaveURL(/[?&]readonly=1\b/);
  await page.reload();
  await expect(documentEditor(page)).toHaveAttribute('contenteditable', 'false');
});

test("a press on the toolbar between or around its buttons keeps the text focused, its caret where it was, and a phone's dock", async ({
  page,
  press,
  hasTouch,
  browserName,
}) => {
  const editor = documentEditor(page);
  await caretAtEnd(editor.locator('p').first(), press);
  // The text before it: the same place can be given in a text or beside it.
  const caret = () =>
    editor.evaluate((text) => {
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(getSelection()!.focusNode!, getSelection()!.focusOffset);
      return range.toString();
    });
  const before = await caret();
  const dock = page.locator('.zre-dock');
  await expect(dock).toBeVisible();

  // The first divider brought to the middle of the row: on a phone the row scrolls sideways, and starts with it out
  // of sight. Then 3 pixels above and below the button after it, in the row's own room, and the divider itself.
  const divider = dock.locator('.zre-dock__divider').first();
  await divider.evaluate((line) => line.scrollIntoView({ block: 'nearest', inline: 'center' }));
  const line = await divider.boundingBox();
  const button = await divider.locator('xpath=following-sibling::button[1]').boundingBox();
  expect(line && button).toBeTruthy();
  const places = {
    'above a button': [button!.x + button!.width / 2, button!.y - 3],
    'below a button': [button!.x + button!.width / 2, button!.y + button!.height + 3],
    'on a divider': [line!.x + line!.width / 2, line!.y + line!.height / 2],
  } as const;
  for (const [where, [x, y]] of Object.entries(places)) {
    // The dock's own place, and no button's.
    const hit = await page.evaluate(
      ([px, py]) => {
        const found = document.elementFromPoint(px, py);
        return found?.closest('.zre-dock') != null && found.closest('button') == null;
      },
      [x, y] as const,
    );
    expect(hit, where).toBe(true);
    // A finger where the page has one, apart from the tap before as a hand is (support.ts); WebKit's phone presses
    // with the mouse.
    if (hasTouch && browserName !== 'webkit') {
      await page.waitForTimeout(450);
      await page.touchscreen.tap(x, y);
    } else {
      await page.mouse.click(x, y);
    }
    await expect(editor, where).toBeFocused();
    expect(await caret(), where).toEqual(before);
    await expect(dock, where).toBeVisible();
  }
});

test('the editor and the read view speak the language picked', async ({ page, press }) => {
  const editor = documentEditor(page);
  await page.getByLabel('Editor language').selectOption('vi');
  await expect(page).toHaveURL(/[?&]lang=vi\b/);
  await press(editor.locator('p').first());
  await expect(page.getByRole('button', { name: 'Chèn', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'In đậm', exact: true })).toBeAttached();
  await expect(editor.locator('.zre-contents')).toContainText('Mục lục');
  await expect(page.getByTestId('read-view').locator('.zdoc-toc')).toContainText('Mục lục');
  // Back to English, in the same editor.
  await page.getByLabel('Editor language').selectOption('en');
  await press(editor.locator('p').first());
  await expect(page.getByRole('button', { name: 'Insert', exact: true })).toBeVisible();
  await expect(page.getByTestId('read-view').locator('.zdoc-toc')).toContainText('Contents');
});

test('the dark theme reaches the editor and the read view', async ({ page }) => {
  await page.getByLabel('Theme').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(documentEditor(page)).toHaveCSS('color', 'rgb(230, 237, 243)');
  await expect(page.getByTestId('read-view')).toHaveCSS('color', 'rgb(230, 237, 243)');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test.describe('with a dark system theme', () => {
  test.use({ colorScheme: 'dark' });

  test('the page starts dark', async ({ page }) => {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByLabel('Theme')).toHaveValue('dark');
  });
});

test('the document is kept between visits, until Start over', async ({ page, press }) => {
  const kept = 'Kept for the next visit.';
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type(kept);
  await expect(page.getByTestId('stored-value')).toContainText(kept);
  // The page keeps the document a moment after it shows the stored value: reloaded once it has.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('playground.document') ?? '')).toContain(kept);
  await page.reload();
  await expect(documentEditor(page)).toContainText(kept);
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(documentEditor(page).locator('h1')).toHaveText('A tour of the editor');
  await expect(documentEditor(page)).not.toContainText(kept);
  await page.reload();
  await expect(documentEditor(page).locator('h1')).toHaveText('A tour of the editor');
  await expect(documentEditor(page)).not.toContainText(kept);
});

test('writing for older readers lowers the newer blocks', async ({ page }) => {
  const stored = page.getByTestId('stored-value');
  await expect(stored).toContainText('data-zdoc-schema="2"');
  await expect(stored).toContainText('data-type="steps"');
  await page.getByLabel('Writes schema').selectOption('1');
  await expect(stored).toContainText('data-zdoc-schema="1"');
  await expect(stored).not.toContainText('data-type="steps"');
  await expect(stored).not.toContainText('data-type="tabs"');
  await expect(page).toHaveURL(/[?&]schema=1\b/);
  // Their words stay, as blocks an older reader knows.
  await expect(page.getByTestId('read-view')).toContainText('The packages and their peers.');
});

test('a comment offers fewer blocks than a note', async ({ page, press }) => {
  const editor = documentEditor(page);
  const insert = page.getByRole('button', { name: 'Insert', exact: true });
  const sheet = page.getByRole('dialog', { name: 'Insert' });
  await press(editor.locator('p').first());
  await press(insert);
  await expect(sheet.getByRole('button', { name: /^Table\b/ }).first()).toBeVisible();
  await press(sheet.getByRole('button', { name: 'Close', exact: true }));
  await expect(sheet).toBeHidden();

  await page.getByLabel('Profile').selectOption('comment');
  await expect(page).toHaveURL(/[?&]profile=comment\b/);
  await press(editor.locator('p').first());
  await press(insert);
  await expect(sheet.getByRole('button', { name: 'Image From your photos or camera' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: /^Table\b/ })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: /^Callout\b/ })).toHaveCount(0);
});
