import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, type Press, test } from './support';

/** Where the playground keeps its document between visits, as HTML: a test's own, read on the next load. */
async function keepDocument(page: Page, html: string): Promise<void> {
  await page.evaluate((value) => localStorage.setItem('playground.document', value), html);
  await page.reload();
}

/** Whether `inner` shows whole across `outer`: inside its left and right edges. */
async function insideAcross(inner: Locator, outer: Locator): Promise<boolean> {
  const [box, frame] = [await inner.boundingBox(), await outer.boundingBox()];

  return box !== null && frame !== null && box.x >= frame.x - 1 && box.x + box.width <= frame.x + frame.width + 1;
}

/** Selects `word` in `block`, as a double click would, once the editor has read the selection. */
async function selectWord(block: Locator, word: string): Promise<void> {
  await block.evaluate(async (element, text) => {
    const read = new Promise((resolve) => {
      document.addEventListener('selectionchange', resolve, { once: true });
      setTimeout(resolve, 500);
    });
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(text) ?? -1;
      if (at !== -1) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + text.length);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
        break;
      }
    }
    await read;
  }, word);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

/** Opens the find bar from the text: Mod-F with a keyboard, Find in More options on a phone. */
async function openFind(page: Page, phone: boolean, press: Press): Promise<Locator> {
  await press(documentEditor(page).locator('p').first());
  if (phone) {
    await press(page.getByRole('button', { name: 'More options', exact: true }));
    await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Find' }));
  } else {
    await page.keyboard.press('ControlOrMeta+f');
  }
  const bar = page.getByRole('search', { name: 'Find' });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('textbox', { name: 'Find in note' })).toBeFocused();

  return bar;
}

/** Whether `match` is on the screen and clear of the bar: under it above the text, over it on a phone. */
async function inView(page: Page, match: Locator, bar: Locator, phone: boolean): Promise<boolean> {
  const [box, barBox, screen] = [await match.boundingBox(), await bar.boundingBox(), page.viewportSize()];
  if (!box || !barBox || !screen) {
    return false;
  }

  return phone
    ? box.y >= 0 && box.y + box.height <= barBox.y
    : box.y >= barBox.y + barBox.height && box.y + box.height <= screen.height;
}

test('finds as it is typed, shows the match clear of the bar, and closes back to the text at it', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  const bar = await openFind(page, phone, press);
  // In the dock's place: above the text with a mouse, at the bottom of the screen on a phone.
  await expect(page.locator('.zre-dock')).toHaveCount(0);
  const count = bar.locator('.zre-find__count');

  // Accents count only when asked: "viet" finds both of the sample's "Việt".
  await page.keyboard.type('viet');
  await expect(count).toHaveText('1/2');
  await expect(editor.locator('.zre-find-match')).toHaveText(['Việt', 'Việt']);
  // A screen reader is told in words, once typing pauses.
  await expect(bar.getByRole('status')).toHaveText('1 of 2');
  await press(bar.getByRole('button', { name: 'Match accents' }));
  await expect(count).toHaveText('No results');
  await press(bar.getByRole('button', { name: 'Match accents' }));

  // The sample's last paragraph, far below: scrolled to as it is found.
  await bar.getByRole('textbox', { name: 'Find in note' }).fill('Telex');
  await expect(count).toHaveText('1/1');
  const current = editor.locator('.zre-find-match--current');
  await expect(current).toHaveText('Telex');
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);

  if (phone) {
    await press(bar.getByRole('button', { name: 'Close' }));
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(bar).toHaveCount(0);
  await expect(editor.locator('.zre-find-match')).toHaveCount(0);
  await expect(editor).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('Telex');
});

test('Enter opens the closed section a match is in, and shows the tab another one is in', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  const section = editor.locator('div[data-type="details"]', { hasText: 'A section that folds' });
  const toggle = section.locator('button.zre-details__toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const bar = await openFind(page, phone, press);
  const field = bar.getByRole('textbox', { name: 'Find in note' });

  // Found, but left closed until it is gone to.
  await page.keyboard.type('until it is');
  await expect(bar.locator('.zre-find__count')).toHaveText('1/1');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const current = editor.locator('.zre-find-match--current');
  await expect(current).toHaveText('until it is');
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);
  await expect(field).toBeFocused();

  // In the tab not shown: Enter shows it.
  await field.fill('pnpm add');
  await expect(bar.locator('.zre-find__count')).toHaveText('1/1');
  await page.keyboard.press('Enter');
  await expect(current).toHaveText('pnpm add');
  await expect(current).toBeVisible();
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);
});

test('Replace all changes every match in one step, which the notice’s Undo takes back', async ({
  page,
  phone,
  press,
}) => {
  const editor = documentEditor(page);
  const bar = await openFind(page, phone, press);
  const count = bar.locator('.zre-find__count');
  await page.keyboard.type('Telex');
  await expect(count).toHaveText('1/1');

  const current = editor.locator('.zre-find-match--current');
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);

  // The replace row makes the bar taller: what Replace would change stays clear of it.
  await press(bar.getByRole('button', { name: 'Replace', exact: true }));
  const replacement = bar.getByRole('textbox', { name: 'Replace with' });
  await expect(replacement).toBeFocused();
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);
  await page.keyboard.type('VIQR');
  await press(bar.getByRole('button', { name: 'Replace all' }));
  await expect(editor).toContainText('bằng VIQR và VNI');
  await expect(page.locator('.zre__notice')).toHaveText('Replaced 1');
  await expect(count).toHaveText('No results');

  // On a phone, the notice's Undo sits by the thumb, above the bar.
  const undo = page.locator(phone ? '.zre-undo-bar .zre-undo' : '.zre__notices .zre-undo');
  if (phone) {
    const [undoBox, barBox] = [await page.locator('.zre-undo-bar').boundingBox(), await bar.boundingBox()];
    expect(undoBox && barBox && undoBox.y + undoBox.height <= barBox.y + 0.5).toBe(true);
  }
  await press(undo);
  await expect(editor).toContainText('bằng Telex và VNI');
  await expect(count).toHaveText('1/1');

  // Replace again hides the row, its field with it: the find field takes focus, not the page.
  await press(replacement);
  await expect(replacement).toBeFocused();
  await press(bar.getByRole('button', { name: 'Replace', exact: true, expanded: true }));
  await expect(replacement).toHaveCount(0);
  await expect(bar.getByRole('textbox', { name: 'Find in note' })).toBeFocused();
});

test('finds a word while a phone keyboard is still composing it', async ({ page, phone, press, browserName }) => {
  test.skip(!phone || browserName !== 'chromium', 'compositions are sent through the Chrome DevTools Protocol');
  const editor = documentEditor(page);
  const bar = await openFind(page, phone, press);
  const field = bar.getByRole('textbox', { name: 'Find in note' });
  await field.evaluate((element) => {
    element.dataset['composed'] = 'no';
    element.addEventListener('compositionend', () => (element.dataset['composed'] = 'yes'));
  });

  // As Android's keyboards do: the word stays composed until a space or the search key.
  const cdp = await page.context().newCDPSession(page);
  for (const text of ['v', 'vi', 'vie', 'viet']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }
  await expect(bar.locator('.zre-find__count')).toHaveText('1/2');
  await expect(editor.locator('.zre-find-match')).toHaveText(['Việt', 'Việt']);
  await expect(field).toHaveAttribute('data-composed', 'no');

  await cdp.send('Input.insertText', { text: 'viet' });
  await expect(field).toHaveAttribute('data-composed', 'yes');
  await expect(field).toHaveValue('viet');
  await expect(bar.locator('.zre-find__count')).toHaveText('1/2');
});

test('what is typed after Mod-F stays out of the note while the bar’s code is on its way', async ({ page, phone }) => {
  test.skip(phone, 'Mod-F is a keyboard’s');
  // The bar's code held back, as on a slow connection: it is asked for as the text takes focus.
  await page.route('**/assets/find-bar-*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.reload();
  const editor = documentEditor(page);
  const paragraph = editor.locator('p', { hasText: 'bằng Telex và VNI' });
  const before = await paragraph.textContent();

  await paragraph.click();
  await selectWord(paragraph, 'Telex');
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('doanh thu');

  const bar = page.getByRole('search', { name: 'Find' });
  await expect(bar).toBeVisible({ timeout: 10_000 });
  const field = bar.getByRole('textbox', { name: 'Find in note' });
  await expect(field).toHaveValue('Telex');
  await expect(field).toBeFocused();
  await expect(paragraph).toHaveText(before ?? '');
});

test('shows a match in a table wider than a phone before Replace changes it', async ({ page, phone, press }) => {
  test.skip(!phone, 'a table wider than a phone');
  const cells = (texts: readonly string[]) => texts.map((text) => `<td colwidth="140"><p>${text}</p></td>`).join('');
  const columns = ['Tháng', 'Một', 'Hai', 'Ba', 'Bốn', 'Năm', 'Sáu', 'Ghi chú'];
  await keepDocument(
    page,
    '<p>Bảng thu chi của quý</p>' +
      `<table><tbody><tr>${cells(columns)}</tr><tr>${cells([...columns.slice(0, 7).map(() => '—'), 'Doanh thu'])}</tr></tbody></table>` +
      '<p>Hết bảng</p>',
  );
  const editor = documentEditor(page);
  const table = editor.locator('.tableWrapper');
  const bar = await openFind(page, phone, press);

  // Found far to the right: the table scrolls sideways to it, and Next keeps it there.
  await page.keyboard.type('doanh thu');
  await expect(bar.locator('.zre-find__count')).toHaveText('1/1');
  const current = editor.locator('.zre-find-match--current');
  await expect.poll(() => insideAcross(current, table)).toBe(true);
  await table.evaluate((element) => (element.scrollLeft = 0));
  await press(bar.getByRole('button', { name: 'Next match' }));
  await expect.poll(() => insideAcross(current, table)).toBe(true);

  // The table swiped back: Replace's first press shows the match, the second changes it.
  await table.evaluate((element) => (element.scrollLeft = 0));
  await expect.poll(() => insideAcross(current, table)).toBe(false);
  await press(bar.getByRole('button', { name: 'Replace', exact: true }));
  const replacement = bar.getByRole('textbox', { name: 'Replace with' });
  await expect(replacement).toBeFocused();
  await page.keyboard.type('Chi phí');
  const replace = bar.locator('.zre-find__row--replace').getByRole('button', { name: 'Replace', exact: true });
  await press(replace);
  await expect.poll(() => insideAcross(current, table)).toBe(true);
  await expect(editor.locator('td').last()).toHaveText('Doanh thu');
  await press(replace);
  await expect(editor.locator('td').last()).toHaveText('Chi phí');
});

test('keeps the find field wide beside “No results” on a small phone, in Vietnamese', async ({
  page,
  phone,
  press,
}) => {
  test.skip(!phone, 'a small phone');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByLabel('Editor language').selectOption('vi');
  await press(documentEditor(page).locator('p').first());
  await press(page.getByRole('button', { name: 'Tuỳ chọn khác', exact: true }));
  await press(page.getByRole('dialog', { name: 'Tuỳ chọn khác' }).getByRole('button', { name: 'Tìm' }));
  const bar = page.getByRole('search', { name: 'Tìm' });
  const field = bar.getByRole('textbox', { name: 'Tìm trong ghi chú' });
  await expect(field).toBeFocused();

  await page.keyboard.type('hợp đồng thuê nhà');
  await expect(bar.locator('.zre-find__count')).toHaveText('Không có kết quả');
  // What is typed shows whole, in a field that keeps most of the row.
  expect(await field.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect((await field.boundingBox())?.width ?? 0).toBeGreaterThan(160);
  // The words show whole too, in the row below, before Replace.
  const count = bar.locator('.zre-find__count');
  expect(await count.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const [countBox, replaceBox] = [
    await count.boundingBox(),
    await bar.getByRole('button', { name: 'Thay thế', exact: true }).boundingBox(),
  ];
  expect(countBox && replaceBox && countBox.x + countBox.width <= replaceBox.x).toBe(true);
});

test('scrolls at once in a box that scrolls smoothly, and the page only for what the box cannot show', async ({
  page,
  phone,
  press,
}) => {
  test.skip(phone, 'a panel that scrolls, above the fold');
  // The editor's panel as a box of its own that scrolls smoothly, as a dialog's body might.
  await page.addStyleTag({
    content:
      'section[aria-labelledby="pg-editor-title"] { max-height: 300px; overflow-y: auto; scroll-behavior: smooth }',
  });
  const panel = page.locator('section[aria-labelledby="pg-editor-title"]');
  const bar = await openFind(page, phone, press);
  const before = await page.evaluate(() => scrollY);

  // The sample's last paragraph, far down the panel: the panel scrolls to it, and the page stays.
  await page.keyboard.type('Telex');
  await expect(bar.locator('.zre-find__count')).toHaveText('1/1');
  const current = documentEditor(page).locator('.zre-find-match--current');
  await expect.poll(() => inView(page, current, bar, phone)).toBe(true);
  const [match, frame] = [await current.boundingBox(), await panel.boundingBox()];
  expect(match && frame && match.y >= frame.y && match.y + match.height <= frame.y + frame.height).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

test("finds a person's name in a chip, highlights the whole chip, and Replace leaves it", async ({
  page,
  phone,
  press,
}) => {
  const person = (name: string) =>
    `<span data-type="mention" data-mention="true" data-mention-id="${name}" data-mention-name="${name}" data-mention-type="user">@${name}</span>`;
  await keepDocument(page, `<p>Ask ${person('Mai Võ')} if vo is a word, or ${person('Võ An')}</p>`);
  const bar = await openFind(page, phone, press);
  await bar.getByRole('textbox', { name: 'Find in note' }).fill('vo');
  const matches = documentEditor(page).locator('.zre-find-match');
  await expect(matches).toHaveText(['@Mai Võ', 'vo', '@Võ An']);
  // Seen on a chip as on the text, though a chip has a background of its own.
  const looks = await matches.evaluateAll((all) =>
    all.map((each) => [each.classList.contains('zre-find-match--current'), getComputedStyle(each).backgroundColor]),
  );
  expect(looks.filter(([current]) => current)).toHaveLength(1);
  for (const [current, background] of looks) {
    expect(background).toBe(current ? 'rgba(249, 115, 22, 0.55)' : 'rgba(250, 204, 21, 0.35)');
  }

  await press(bar.getByRole('button', { name: 'Replace', exact: true }).first());
  await bar.getByRole('textbox', { name: 'Replace with' }).fill('or');
  await press(bar.getByRole('button', { name: 'Replace all' }));
  await expect(documentEditor(page).locator('p').first()).toHaveText('Ask @Mai Võ if or is a word, or @Võ An');
});
