import type { Page } from '@playwright/test';

import { documentEditor, expect, type Press, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

/** Apple's devices, where Mod is ⌘: the test the editor's keymaps make. */
const apple = (page: Page): Promise<boolean> => page.evaluate(() => /Mac|iP(hone|[oa]d)/.test(navigator.platform));

/** Opens an entry of More options, in the editor's toolbar: on a phone, the dock over the keyboard. */
async function fromMore(page: Page, press: Press, name: string): Promise<void> {
  await press(page.getByRole('button', { name: 'More options', exact: true }));
  await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name, exact: true }));
}

test.describe('with a mouse', () => {
  test.beforeEach(({ phone }) => {
    test.skip(phone, 'the keyboard shortcuts');
  });

  test('Mod-/ lists the shortcuts, a search filters them, and Escape gives the text its focus back', async ({
    page,
    press,
  }) => {
    const editor = documentEditor(page);
    await press(editor.getByText('Numbers'));
    await page.keyboard.press('ControlOrMeta+/');
    const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(sheet).toBeVisible();
    const search = sheet.getByRole('searchbox', { name: 'Search shortcuts' });
    await expect(search).toBeFocused();
    const mac = await apple(page);
    const row = (name: string) =>
      sheet.locator('.zre-shortcuts__row').filter({ has: page.getByRole('term').getByText(name, { exact: true }) });
    await expect(row('Bold').locator('kbd')).toHaveText([mac ? '⌘B' : 'Ctrl+B']);
    await expect(row('Bold').locator('code')).toHaveText(['**…**']);
    await expect(row('Move block up').locator('kbd')).toHaveText([mac ? '⌥⇧↑' : 'Alt+Shift+↑']);

    await search.fill('STRIKE');
    await expect(sheet.getByRole('term')).toHaveText(['Strikethrough']);
    await search.fill(mac ? 'cmd shift z' : 'ctrl shift z');
    await expect(sheet.getByRole('term')).toHaveText(['Redo']);
    await search.fill('nothing like it');
    await expect(sheet.getByRole('term')).toHaveCount(0);
    await expect(sheet.getByRole('status')).toHaveText('No shortcut matches.');

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(editor).toBeFocused();
  });

  test("More options offers them with the chord that opens them; the toolbar's buttons name their chords", async ({
    page,
    press,
  }) => {
    const mac = await apple(page);
    // The names stay as they were: only the tooltip and aria-keyshortcuts say the keys.
    const bold = page.getByRole('button', { name: 'Bold', exact: true });
    await expect(bold).toHaveAttribute('title', mac ? 'Bold (⌘B)' : 'Bold (Ctrl+B)');
    await expect(bold).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+B' : 'Control+B');
    await expect(page.getByRole('button', { name: 'Redo', exact: true })).toHaveAttribute(
      'aria-keyshortcuts',
      mac ? 'Shift+Meta+Z Meta+Y' : 'Control+Shift+Z Control+Y',
    );

    // The selection's toolbar too.
    await documentEditor(page).getByText('Numbers').dblclick();
    const selectionBold = page
      .getByRole('toolbar', { name: 'Format selection' })
      .getByRole('button', { name: 'Bold', exact: true });
    await expect(selectionBold).toBeVisible();
    await expect(selectionBold).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+B' : 'Control+B');

    await press(page.getByRole('button', { name: 'More options', exact: true }));
    const entry = page
      .getByRole('dialog', { name: 'More options' })
      .getByRole('button', { name: 'Keyboard shortcuts' });
    await expect(entry).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+/' : 'Control+/');
    await expect(entry.locator('kbd')).toHaveText(mac ? '⌘/' : 'Ctrl+/');
    await press(entry);
    const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.zre-shortcuts__name')).toHaveText([
      'Text',
      'Blocks',
      'Lists',
      'Moving around',
      'Links',
      'Tables',
    ]);
    await press(sheet.getByRole('button', { name: 'Close', exact: true }));
    await expect(sheet).toBeHidden();
  });
});

test.describe('on a phone', () => {
  test.beforeEach(({ phone }) => {
    test.skip(!phone, 'the typing tips');
  });

  test('More options offers the typing tips: what to type, an example each, and the keyboard back after', async ({
    page,
    press,
  }) => {
    const editor = documentEditor(page);
    await press(editor.getByText('Numbers'));
    await fromMore(page, press, 'Typing tips');
    const sheet = page.getByRole('dialog', { name: 'Typing tips' });
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);

    await expect(sheet.locator('.zre-shortcuts__name')).toHaveText(['Text', 'Blocks', 'Lists']);
    await expect(sheet.locator('.zre-shortcuts__example')).toHaveText([
      '**Bold**',
      '*Italic*',
      '~~Strikethrough~~',
      '`Inline code`',
      '==Highlight==',
      '# Heading 1',
      '## Heading 2',
      '### Heading 3',
      '> Quote',
      '``` Code block',
      '---',
      '- Bulleted list',
      '1. Numbered list',
      '[ ] To-do list',
    ]);
    // No chords on a phone's keyboard.
    await expect(sheet.locator('kbd')).toHaveCount(0);

    await press(sheet.getByRole('button', { name: 'Close', exact: true }));
    await expect(sheet).toBeHidden();
    await expect(editor).toBeFocused();
  });
});
