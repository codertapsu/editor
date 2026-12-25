import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, newLineAfter, test } from './support';

// The playground lends the editor made-up tasks, notes, events, projects and drawings (apps/playground/src/host.ts): its search
// answers after 150 ms and its resolve after 400 ms, and a chip's Open says in a notice what an app
// would open.

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

// The sample's last heading: new lines go right after it.
const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });

/** A chip of one kind, by the kind it stores. */
const chip = (kind: string) => `[data-type="mention"][data-mention-type="${kind}"]`;

/** The editor's chips of one kind. */
const chips = (page: Page, kind: string): Locator => documentEditor(page).locator(chip(kind));

/** The editor's paragraph that holds a chip of `kind`. */
const lineWith = (page: Page, kind: string): Locator =>
  documentEditor(page).locator('p', { has: page.locator(chip(kind)) });

/** A button of the toolbar's row, docked on the keyboard on a phone. */
const rowButton = (page: Page, name: string): Locator =>
  page.locator('.zre-dock__row').getByRole('button', { name, exact: true });

/** What the editor's notice says. */
const notice = (page: Page): Locator => page.locator('.zre', { has: documentEditor(page) }).locator('.zre__notice');

/**
 * The notice's button where this device shows it: on a phone the bar at the bottom of the screen, by
 * the thumb; elsewhere the row under the editor.
 */
const noticeButton = (page: Page, phone: boolean, name: string): Locator =>
  phone
    ? page.locator('.zre-undo-bar').getByText(name, { exact: true })
    : page.locator('.zre__notices').getByRole('button', { name, exact: true });

/** Pastes `text` at the caret as the system's paste does: plain text, in a paste event. */
const paste = (page: Page, text: string): Promise<void> =>
  documentEditor(page).evaluate((editor, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

test('"#" lists tasks once a letter follows it; "# " still makes a heading', async ({ page, press }) => {
  const editor = documentEditor(page);
  const tasks = page.getByRole('listbox', { name: 'Link a task' });
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('# Plans');
  await expect(editor.locator('h1', { hasText: 'Plans' })).toHaveCount(1);
  await expect(tasks).toBeHidden();

  await page.keyboard.press('Enter');
  await page.keyboard.type('See #release');
  await press(tasks.getByRole('option', { name: /Write the release notes/ }));
  await expect(tasks).toBeHidden();
  const task = chips(page, 'task');
  await expect(task).toHaveAttribute('data-mention-name', 'Write the release notes');
  // Resolve says it is done: struck through, and said so.
  await expect(task).toHaveClass(/zre-chip--done/);
  await expect(task).toContainText('Write the release notes');
  // Stored as editor-core writes every chip, and drawn by its kind in the read view, as done too.
  await expect(page.getByTestId('stored-value')).toContainText('data-mention-type="task"');
  await expect(page.getByTestId('stored-value')).toContainText('@Write the release notes');
  const read = page.getByTestId('read-view').locator('.zdoc-mention--task');
  await expect(read).toHaveText('Write the release notes, done');
  await expect(read.getByText('Write the release notes', { exact: true })).toHaveCSS(
    'text-decoration-line',
    'line-through',
  );
});

test('"#" says that it could not search with no connection, and lists again once there is one', async ({
  page,
  context,
  press,
  phone,
}) => {
  const tasks = page.getByRole('listbox', { name: 'Link a task' });
  const failed = "Couldn't search right now. Check your connection.";
  const line = page.locator('.zre-suggest');
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('See #re');
  await expect(tasks.getByRole('option').first()).toBeVisible();
  const list = await line.boundingBox();

  await context.setOffline(true);
  await page.keyboard.type('l');
  await expect(line).toHaveText(failed);
  // Where the list was: by the words typed with a mouse, over the dock on a phone.
  await expect(line).toBeInViewport({ ratio: 1 });
  expect((await line.boundingBox())?.x).toBeCloseTo(list?.x ?? -1, 0);
  if (!phone) {
    const words = await documentEditor(page).locator('p', { hasText: 'See #rel' }).boundingBox();
    const box = await line.boundingBox();
    const [above, below] = [
      (words?.y ?? 0) - ((box?.y ?? 0) + (box?.height ?? 0)),
      (box?.y ?? 0) - ((words?.y ?? 0) + (words?.height ?? 0)),
    ];
    expect(Math.max(above, below)).toBeGreaterThanOrEqual(0);
    expect(Math.max(above, below)).toBeLessThan(24);
  }
  await expect(page.getByRole('status').filter({ hasText: failed })).toHaveCount(1);
  await expect(tasks).toHaveCount(0);

  await context.setOffline(false);
  await page.keyboard.type('e');
  await expect(tasks.getByRole('option', { name: /Write the release notes/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: failed })).toHaveCount(0);

  // Something it searched for and did not find is not that: no line, no list.
  await page.keyboard.type('zz');
  await expect(line).toHaveCount(0);
});

test('a task the reader cannot see reads "No access", and keeps the label it was stored with', async ({
  page,
  press,
}) => {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('#budget');
  await press(page.getByRole('listbox', { name: 'Link a task' }).getByRole('option', { name: /Review the budget/ }));
  const task = chips(page, 'task');
  await expect(task).toHaveText('No access');
  await expect(task).toHaveClass(/zre-chip--denied/);
  await expect(page.getByTestId('stored-value')).toContainText('@Review the budget');
  await expect(page.getByTestId('stored-value')).not.toContainText('No access');
  await expect(page.getByTestId('read-view').locator('.zdoc-mention--task')).toHaveText('No access');
});

test('"[[" lists notes, events, projects and drawings together, each under its icon', async ({ page, press }) => {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Read [[launch');
  const found = page.getByRole('listbox', { name: 'Link something' });
  await expect(found.getByRole('option')).toHaveText([
    /Launch checklist/,
    /Launch party.*Fri 19 Mar, 18:00/,
    /Website launch/,
    /Launch day plan/,
  ]);
  const icons = found.locator('[data-icon]').evaluateAll((all) => all.map((each) => each.getAttribute('data-icon')));
  expect(await icons).toEqual(['description', 'event_note', 'folder', 'draw']);
  await press(found.getByRole('option', { name: /Launch party/ }));
  await expect(found).toBeHidden();
  await expect(chips(page, 'event')).toHaveText('Launch party');
  const read = page.getByTestId('read-view').locator('.zdoc-mention--event');
  await expect(read).toHaveText('Launch party');
  // Its icon is drawn, not only named.
  expect(
    await read
      .locator('.zdoc-icon')
      .evaluate((each) => getComputedStyle(each).maskImage || getComputedStyle(each).webkitMaskImage),
  ).toContain('data:image/svg+xml');
});

test('"@" with a number lists the day; it shows as it reads today and stores its date', async ({ page, press }) => {
  const tomorrow = await page.evaluate(() => {
    const day = new Date();
    day.setDate(day.getDate() + 1);

    return `${day.getDate()}/${day.getMonth() + 1}`;
  });
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type(`Due @${tomorrow}`);
  const list = page.getByRole('listbox', { name: 'Mention someone' });
  await press(list.getByRole('option', { name: /^Tomorrow/ }));
  await expect(list).toBeHidden();
  const day = chips(page, 'date');
  await expect(day).toContainText('Tomorrow');
  await expect(day).toHaveAttribute('data-mention-id', /^\d{4}-\d{2}-\d{2}$/);
  // Stored with its year: right on any later day, wherever it is read.
  const stored = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2} \d{4}$/;
  await expect(day).toHaveAttribute('data-mention-name', stored);
  await expect(page.getByTestId('read-view').locator('.zdoc-mention--date')).toHaveText('Tomorrow');
});

test('"@" with letters lists people alone, those whose name starts with them first', async ({ page, press }) => {
  // In Vietnamese "m" could be tomorrow, the day after and Monday.
  await page.getByLabel('Editor language').selectOption('vi');
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Hỏi @m');
  const options = page.getByRole('listbox', { name: 'Nhắc tên' }).getByRole('option');
  await expect(options).toHaveText([/Lucas Martin/, /Mai Võ/, /Dũng Phạm/, /Emma Wilson/]);
  await expect(options.filter({ hasText: /Ngày|Thứ/ })).toHaveCount(0);
  await page.keyboard.type('ai');
  await expect(options).toHaveCount(1);
  await press(options.first());
  await expect(documentEditor(page).locator('p', { hasText: /^Hỏi/ })).toHaveText(/^Hỏi @Mai Võ\s*$/);
});

test("a chip's row opens it, changes it in the search sheet, and removes it", async ({
  page,
  press,
  phone,
  browserName,
}) => {
  const editor = documentEditor(page);
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Then #spring');
  await press(
    page.getByRole('listbox', { name: 'Link a task' }).getByRole('option', { name: /Plan the spring launch/ }),
  );
  const task = chips(page, 'task');
  await expect(task).toHaveText('Plan the spring launch');

  if (phone) {
    // With the keyboard put away, a tap on the chip leaves it down.
    await press(page.getByRole('button', { name: 'Hide keyboard' }));
    await expect(editor).not.toBeFocused();
  }
  await press(task);
  // Only a real tap tells: WebKit's phone presses with the mouse here (see support.ts).
  if (phone && browserName === 'chromium') {
    await expect(editor).toHaveAttribute('inputmode', 'none');
  }
  await press(rowButton(page, 'Open'));
  await expect(page.locator('#pg-notice')).toHaveText('An app would open the task “Plan the spring launch” here.');

  await press(rowButton(page, 'Change'));
  const sheet = page.getByRole('dialog', { name: 'Link a task' });
  await sheet.getByRole('searchbox', { name: 'Search tasks' }).fill('banners');
  await press(sheet.getByRole('button', { name: /Order the banners/ }));
  await expect(sheet).toBeHidden();
  await expect(task).toHaveAttribute('data-mention-name', 'Order the banners');
  // Closed: muted, and said so.
  await expect(task).toHaveClass(/zre-chip--closed/);
  await expect(page.getByTestId('read-view').locator('.zdoc-mention--task')).toHaveText('Order the banners, closed');

  await press(task);
  await press(rowButton(page, 'Remove'));
  await expect(task).toHaveCount(0);
  await expect(page.getByTestId('read-view').locator('.zdoc-mention--task')).toHaveCount(0);
});

test('"Link a note" in "+" puts a chip where the caret was', async ({ page, press }) => {
  const insert = page.getByRole('button', { name: 'Insert', exact: true });
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Notes:');

  await press(insert);
  await press(
    page
      .getByRole('dialog', { name: 'Insert' })
      .getByRole('button', { name: 'Link a note Searches the notes, to link one' }),
  );
  const sheet = page.getByRole('dialog', { name: 'Link a note' });
  await sheet.getByRole('searchbox', { name: 'Search notes' }).fill('ghi chu');
  await press(sheet.getByRole('button', { name: /Ghi chú họp tuần/ }));
  await expect(sheet).toBeHidden();
  await expect(lineWith(page, 'note')).toHaveText('Notes: Ghi chú họp tuần');
});

test('"Link a project" in "+" finds one, and its address pasted alone becomes its chip', async ({ page, press }) => {
  await newLineAfter(lastHeading(page), press);
  await press(page.getByRole('button', { name: 'Insert', exact: true }));
  await press(
    page
      .getByRole('dialog', { name: 'Insert' })
      .getByRole('button', { name: 'Link a project Searches the projects, to link one' }),
  );
  const sheet = page.getByRole('dialog', { name: 'Link a project' });
  await sheet.getByRole('searchbox', { name: 'Search projects' }).fill('office');
  await press(sheet.getByRole('button', { name: /Office move/ }));
  await expect(sheet).toBeHidden();
  await expect(chips(page, 'project')).toHaveText('Office move');

  await documentEditor(page).focus();
  await paste(page, 'https://example.com/drawings/501');
  await expect(notice(page)).toHaveText('Pasted as a drawing');
  await expect(chips(page, 'drawing')).toHaveText('Launch day plan');
});

test('"/" offers the same entries, and the chip takes the place of what was typed', async ({ page, press, phone }) => {
  test.skip(phone, 'the "/" menu is for the mouse and keyboard');
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Next: /task');
  await press(page.getByRole('listbox', { name: 'Blocks' }).getByRole('option', { name: /Link a task/ }));
  const sheet = page.getByRole('dialog', { name: 'Link a task' });
  const search = sheet.getByRole('searchbox', { name: 'Search tasks' });
  await expect(sheet.getByRole('button', { name: /Plan the spring launch/ })).toBeVisible();
  await search.fill('help pages');
  // Enter takes the first result of what is typed, never of the list the sheet opened with, which is
  // there until the answer: pressed at once, then until it takes one.
  await expect(async () => {
    await search.press('Enter', { timeout: 500 });
    await expect(sheet).toBeHidden({ timeout: 200 });
  }).toPass();
  await expect(lineWith(page, 'task')).toHaveText('Next: Translate the help pages');
});

test('in a read-only editor a click on a chip opens it', async ({ page, press }) => {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Ask #room');
  await press(page.getByRole('listbox', { name: 'Link a task' }).getByRole('option', { name: /Book a room/ }));
  await expect(chips(page, 'task')).toHaveText('Book a room for the workshop');
  await page.getByRole('checkbox', { name: 'Read-only' }).check();
  await expect(documentEditor(page)).toHaveAttribute('contenteditable', 'false');
  await press(chips(page, 'task'));
  await expect(page.locator('#pg-notice')).toHaveText(
    'An app would open the task “Book a room for the workshop” here.',
  );
  await expect(page.locator('.zre-dock__row').getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);
});

test("a task's link pasted alone becomes its chip, and the notice's Undo puts the link back", async ({
  page,
  press,
  phone,
}) => {
  const editor = documentEditor(page);
  const url = 'https://example.com/tasks/101';
  const link = editor.locator(`a[href="${url}"]`);
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('Pasted: ');
  await paste(page, url);
  // In as a link at once, then the task's chip once resolve answers.
  await expect(link).toHaveText(url);
  const task = chips(page, 'task');
  await expect(task).toHaveText('Plan the spring launch');
  await expect(link).toHaveCount(0);
  await expect(notice(page)).toHaveText('Pasted as a task');
  await expect(page.getByTestId('stored-value')).toContainText('data-mention-id="101"');
  await expect(page.getByTestId('read-view').locator('.zdoc-mention--task')).toHaveText('Plan the spring launch');

  await press(noticeButton(page, phone, 'Undo'));
  await expect(task).toHaveCount(0);
  await expect(link).toHaveText(url);
  await expect(notice(page)).toHaveText('Action undone.');
  await expect(page.getByTestId('read-view').locator(`a[href="${url}"]`)).toHaveText(url);
});

test('a chip in the read view is a link, looks as a chip does, and opens with a press or Enter', async ({
  page,
  press,
}) => {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('See #release');
  await press(
    page.getByRole('listbox', { name: 'Link a task' }).getByRole('option', { name: /Write the release notes/ }),
  );
  const link = page.getByTestId('read-view').getByRole('link', { name: 'Write the release notes' });
  await expect(link).toHaveAttribute('href', /^https:\/\/example\.com\/tasks\/\d+$/);
  await expect(link).toHaveCSS('text-decoration-line', 'none');
  await expect(link).toHaveCSS('display', 'inline-flex');

  await press(link);
  const said = page.locator('#pg-notice');
  await expect(said).toHaveText('An app would open the task “Write the release notes” here.');
  await expect(said).toHaveText('', { timeout: 8000 });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(said).toHaveText('An app would open the task “Write the release notes” here.');
});
