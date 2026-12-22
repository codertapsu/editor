import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, newLineAfter, type Press, test } from './support';

// The playground lends "Create task" for a to-do (apps/playground/src/host.ts): about half a second
// later it gives back a made-up task titled with the to-do's line, which its tasks then know. The
// editor page's "To-do action" setting, or `?todo-action=fail` and `cancel` in its address, makes the
// next runs fail, or be cancelled in the app's own sheet.

// The sample's last heading: new lines go right after it.
const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });

/** A button of the toolbar's row, docked on the keyboard on a phone. */
const rowButton = (page: Page, name: string): Locator =>
  page.locator('.zre-dock__row').getByRole('button', { name, exact: true });

/** What the editor's notice says. */
const notice = (page: Page): Locator => page.locator('.zre', { has: documentEditor(page) }).locator('.zre__notice');

/** The line's parts as the editor shows them: its words, and each chip as its kind. */
const parts = (line: Locator): Promise<string[]> =>
  line.evaluate((paragraph) =>
    Array.from(paragraph.childNodes).flatMap((node) =>
      node.nodeType === Node.TEXT_NODE
        ? [node.textContent ?? '']
        : node instanceof HTMLElement && node.dataset['type'] === 'mention'
          ? [`[${node.dataset['mentionType'] ?? ''}]`]
          : [],
    ),
  );

/** A new to-do after the last heading, "Call", a person's chip, "about the contract": its line, the caret at its end. */
async function newTodo(page: Page, press: Press): Promise<Locator> {
  await newLineAfter(lastHeading(page), press);
  await page.keyboard.type('[ ] Call @mai');
  await press(page.getByRole('listbox', { name: 'Mention someone' }).getByRole('option', { name: /Mai Võ/ }));
  await page.keyboard.type('about the contract');
  const line = documentEditor(page).locator('[data-type="taskList"] li p', { hasText: 'about the contract' });
  await expect.poll(() => parts(line)).toEqual(['Call ', '[user]', ' about the contract']);

  return line;
}

test('"Create task" adds the task it made at the end of the to-do, which Undo takes away alone', async ({
  page,
  press,
}) => {
  await page.goto('./');
  const line = await newTodo(page, press);
  const create = rowButton(page, 'Create task');

  await press(create);
  await expect(create).toHaveAttribute('aria-busy', 'true');
  const task = line.locator('[data-type="mention"][data-mention-type="task"]');
  await expect(task).toHaveAttribute('data-mention-name', 'Call @Mai Võ about the contract');
  await expect(task).toContainText('Call @Mai Võ about the contract');
  await expect.poll(() => parts(line)).toEqual(['Call ', '[user]', ' about the contract ', '[task]']);
  await expect(create).not.toHaveAttribute('aria-busy');
  await expect(notice(page)).toHaveText('');
  await expect(page.getByTestId('stored-value')).toContainText('@Call @Mai Võ about the contract');

  await press(rowButton(page, 'Undo'));
  await expect(task).toHaveCount(0);
  await expect.poll(() => parts(line)).toEqual(['Call ', '[user]', ' about the contract']);
});

test('"Create task" that fails says so, and adds nothing', async ({ page, press }) => {
  await page.goto('./');
  await page.getByLabel('To-do action').selectOption('fail');
  const line = await newTodo(page, press);

  await press(rowButton(page, 'Create task'));
  await expect(notice(page)).toHaveText("Couldn't: Create task");
  await expect(rowButton(page, 'Create task')).not.toHaveAttribute('aria-busy');
  expect(await parts(line)).toEqual(['Call ', '[user]', ' about the contract']);
});

test('"Create task" cancelled in the app says nothing, and adds nothing', async ({ page, press }) => {
  await page.goto('./?todo-action=cancel');
  const line = await newTodo(page, press);
  const create = rowButton(page, 'Create task');

  await press(create);
  await expect(create).toHaveAttribute('aria-busy', 'true');
  await expect(create).not.toHaveAttribute('aria-busy');
  await expect(notice(page)).toHaveText('');
  expect(await parts(line)).toEqual(['Call ', '[user]', ' about the contract']);
});

test('on a 360px phone, Bold and Italic stay in view in a to-do, its actions right after them', async ({
  page,
  press,
  phone,
}) => {
  // The toolbar docks on the keyboard, across the screen, on a phone. With a mouse it sits above the
  // editor, in the page's column: the page's own margins, not the editor's row, decide what shows there.
  test.skip(!phone, 'the toolbar docked on the keyboard');
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('./');
  await newTodo(page, press);
  const create = rowButton(page, 'Create task');
  await expect(create).toBeVisible();

  // Where the row shows on the screen, and each button in it.
  const row = await page.locator('.zre-dock__row').boundingBox();
  const left = Math.max(row?.x ?? 0, 0);
  const right = Math.min((row?.x ?? 0) + (row?.width ?? 0), 360);
  for (const name of ['Bold', 'Italic']) {
    const button = await rowButton(page, name).boundingBox();
    expect(button?.x, name).toBeGreaterThanOrEqual(left);
    expect((button?.x ?? Infinity) + (button?.width ?? 0), name).toBeLessThanOrEqual(right);
  }
  const italic = await rowButton(page, 'Italic').boundingBox();
  expect((await create.boundingBox())?.x).toBeGreaterThanOrEqual((italic?.x ?? Infinity) + (italic?.width ?? 0));
});
