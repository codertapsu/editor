import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, newLineAfter, type Press, test } from './support';

// The sample's last heading: the template goes on a new line right after it.
const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });

/**
 * Opens the template sheet on a new line after the sample's last heading, as this device does: "/"
 * and its Template with a mouse and a keyboard, the dock's "+" and its Templates by touch.
 */
async function openTemplates(page: Page, phone: boolean, press: Press): Promise<Locator> {
  await newLineAfter(lastHeading(page), press);
  if (phone) {
    await press(page.getByRole('button', { name: 'Insert', exact: true }));
    await press(
      page
        .getByRole('dialog', { name: 'Insert' })
        .getByRole('button', { name: 'Templates Ready-made content to start from' }),
    );
  } else {
    await page.keyboard.type('/temp');
    await press(page.getByRole('listbox', { name: 'Blocks' }).getByRole('option', { name: /Template/ }));
  }
  const sheet = page.getByRole('dialog', { name: 'Templates' });
  await expect(sheet).toBeVisible();
  return sheet;
}

test('a template goes in where "/" or "+" was opened, and one Undo takes all of it back', async ({
  page,
  phone,
  press,
}) => {
  await page.goto('./');
  const editor = documentEditor(page);
  const tables = await editor.locator('table').count();
  const sheet = await openTemplates(page, phone, press);
  // Its body takes focus, for a screen reader to start there, and is no control: no ring round it,
  // though with a mouse focus came from the text, which a browser takes as from the keys.
  const body = sheet.locator('.zre-templates__body');
  await expect(body).toBeFocused();
  await expect(body).toHaveCSS('outline-style', 'none');

  // The playground's templates, a moment later, as from a server: one picked shows as it would go in.
  await press(sheet.getByRole('button', { name: /^Meeting notes/ }));
  const preview = sheet.locator('.zre-templates__preview');
  await expect(preview.getByRole('heading', { level: 2 })).toHaveText('Meeting notes');
  await expect(preview.locator('table')).toHaveCount(1);
  await expect(preview.locator('.zdoc > :first-child')).toHaveCSS('margin-top', '0px');
  await expect(preview.locator('.zdoc > :last-child')).toHaveCSS('margin-bottom', '0px');
  // Back to the list, its row ready for a press.
  await press(sheet.getByRole('button', { name: 'Back', exact: true }));
  const row = sheet.getByRole('button', { name: /^Meeting notes/ });
  await expect(row).toBeFocused();
  await press(row);
  await press(sheet.getByRole('button', { name: 'Insert', exact: true }));
  await expect(sheet).toBeHidden();

  // In place of the new line (with a mouse, of the "/temp" typed on it), after the last heading.
  const inserted = editor.getByRole('heading', { level: 2, name: 'Meeting notes', exact: true });
  await expect(inserted).toBeVisible();
  // Right where it was opened: the block after the last heading is the template's own heading.
  await expect(lastHeading(page).locator('xpath=following-sibling::*[1][self::h2]')).toHaveText('Meeting notes');
  await expect(editor.locator('table')).toHaveCount(tables + 1);
  await expect(editor.locator('li', { hasText: 'Share these notes with everyone' })).toHaveCount(1);
  await expect(editor).not.toContainText('/temp');
  await expect(editor).toBeFocused();
  await expect(
    page.getByTestId('read-view').getByRole('heading', { level: 2, name: 'Meeting notes', exact: true }),
  ).toBeVisible();

  // One Undo, with the keyboard or the dock's button: every block of it goes, and the line is as it was.
  if (phone) {
    await press(page.getByRole('button', { name: 'Undo', exact: true }));
  } else {
    await page.keyboard.press('ControlOrMeta+z');
  }
  await expect(inserted).toHaveCount(0);
  await expect(editor.locator('table')).toHaveCount(tables);
  await expect(editor.locator('li', { hasText: 'Share these notes with everyone' })).toHaveCount(0);
  if (!phone) {
    await expect(editor.locator('p', { hasText: '/temp' })).toHaveText('/temp');
  }
  await expect(page.getByTestId('read-view')).not.toContainText('Share these notes with everyone');
});

test('a list that fails says so, and Retry lists the templates', async ({ page, phone, press }) => {
  // The playground's next list fails, as its address asks.
  await page.goto('./?templates=fail');
  const sheet = await openTemplates(page, phone, press);

  await expect(sheet.getByRole('alert')).toHaveText("Couldn't load the templates.");
  await expect(sheet.getByRole('button', { name: /^Meeting notes/ })).toHaveCount(0);
  await press(sheet.getByRole('button', { name: 'Retry', exact: true }));
  // The one written in Markdown too, with the page's Markdown.
  for (const name of [/^Meeting notes/, /^Weekly plan/, /^Bug report/]) {
    await expect(sheet.getByRole('button', { name })).toBeVisible();
  }
  await expect(sheet.getByRole('alert')).toHaveCount(0);

  // Closed without a template: nothing goes in, and the editor has focus again.
  await press(sheet.getByRole('button', { name: 'Close', exact: true }));
  await expect(sheet).toBeHidden();
  await expect(documentEditor(page)).toBeFocused();
  await expect(documentEditor(page).getByRole('heading', { name: 'Meeting notes' })).toHaveCount(0);
});

test('a note is saved as a template, found first in the list, named anew, put in and deleted', async ({
  page,
  phone,
  press,
}) => {
  await page.goto('./');
  const editor = documentEditor(page);
  await press(editor.locator('p').first());
  await press(page.getByRole('button', { name: 'More options', exact: true }));
  await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Save as template' }));
  const save = page.getByRole('dialog', { name: 'Save as template' });
  const name = save.getByRole('textbox', { name: "The template's name" });
  await expect(name).toHaveValue('A tour of the editor');
  await name.fill('My tour');
  await press(save.getByRole('button', { name: 'Save', exact: true }));
  await expect(save).toBeHidden();
  await expect(page.locator('.zre', { has: editor }).locator('.zre__notice')).toHaveText('Saved as a template.');

  const sheet = await openTemplates(page, phone, press);
  await expect(sheet.getByRole('heading', { name: 'Yours' })).toBeVisible();
  const rows = sheet.locator('[data-template]');
  await expect(rows.first()).toHaveText('My tour');
  await press(rows.first());
  // The people in it are words, its to-dos not done.
  await expect(sheet.locator('.zdoc-mention:not([class*="--"])')).toHaveCount(0);
  await expect(sheet.locator('[role="checkbox"][aria-checked="true"]')).toHaveCount(0);

  await press(sheet.getByRole('button', { name: 'Rename' }));
  await sheet.getByRole('textbox', { name: "The template's name" }).fill('The tour');
  await press(sheet.getByRole('button', { name: 'Save', exact: true }));
  await expect(sheet.getByRole('heading', { name: 'The tour', exact: true })).toBeVisible();

  await press(sheet.getByRole('button', { name: 'Delete' }));
  await press(sheet.getByRole('group', { name: 'Delete this template?' }).getByRole('button', { name: 'Delete' }));
  await expect(sheet.getByRole('status')).toHaveText('Template deleted.');
  await expect(sheet.getByText('The tour', { exact: true })).toHaveCount(0);
});
