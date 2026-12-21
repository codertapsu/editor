import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, newLineAfter, type Press, test } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

/** Opens the outline from More options, in the editor's toolbar: on a phone, the dock over the keyboard. */
async function openOutline(page: Page, press: Press): Promise<void> {
  await press(page.getByRole('button', { name: 'More options', exact: true }));
  await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Outline' }));
}

/** A heading of the editor's, not the read view's. */
const editorHeading = (page: Page, name: string): Locator =>
  documentEditor(page).getByRole('heading', { name, exact: true });

/** Whether the caret is at the start of `heading`. */
const caretAtStart = (heading: Locator): Promise<boolean> =>
  heading.evaluate((element) => {
    const selection = getSelection();
    return Boolean(
      selection?.isCollapsed &&
      selection.anchorNode &&
      element.contains(selection.anchorNode) &&
      selection.anchorOffset === 0,
    );
  });

/** Where the top of `heading` is in the window, in CSS pixels. */
const topOf = async (heading: Locator): Promise<number> => (await heading.boundingBox())?.y ?? Number.NaN;

test.describe('with a mouse', () => {
  test.beforeEach(({ phone }) => {
    test.skip(phone, 'the outline with a mouse');
  });

  test('beside a wide editor, a sticky panel: a click takes the caret to the heading', async ({ page, press }) => {
    // The page in one column: the editor 1024px wide or more.
    await page.addStyleTag({ content: '.pg-columns { grid-template-columns: minmax(0, 1fr) !important; }' });
    const editor = documentEditor(page);
    await press(editor.getByText('Numbers'));
    await openOutline(page, press);
    const outline = page.getByRole('navigation', { name: 'Outline' });
    await expect(outline).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Outline' })).toHaveCount(0);
    // At the text's end.
    const text = await page.locator('.zre__content').boundingBox();
    const panel = await outline.boundingBox();
    expect(text && panel && panel.x >= text.x + text.width).toBe(true);

    await press(outline.getByRole('button', { name: 'Tables', exact: true }));
    const tables = editorHeading(page, 'Tables');
    await expect(editor).toBeFocused();
    await expect.poll(() => caretAtStart(tables)).toBe(true);
    await expect.poll(() => topOf(tables)).toBeLessThan(80);
    expect(await topOf(tables)).toBeGreaterThanOrEqual(0);
    await expect(outline.getByRole('button', { name: 'Tables', exact: true })).toHaveAttribute(
      'aria-current',
      'location',
    );
    // Sticky: the page scrolled, the panel stays at the top of the window.
    await expect.poll(async () => (await outline.locator('.zre-outline__frame').boundingBox())?.y).toBeLessThan(40);

    // With focus away, the last heading scrolled past is the one marked.
    await page.getByRole('heading', { name: 'The editor', exact: true }).click();
    await expect(editor).not.toBeFocused();
    await editorHeading(page, 'Media').evaluate((element) =>
      window.scrollBy(0, element.getBoundingClientRect().top + 60),
    );
    await expect(outline.getByRole('button', { name: 'Media', exact: true })).toHaveAttribute(
      'aria-current',
      'location',
    );

    await press(outline.getByRole('button', { name: 'Close outline' }));
    await expect(outline).toBeHidden();
  });

  test('on a narrow editor, a sheet: a heading in a closed section is opened to', async ({ page, press }) => {
    const editor = documentEditor(page);
    // A heading in the folded section, then the section folded again.
    await press(editor.getByRole('button', { name: 'Show content' }));
    await newLineAfter(editor.getByText('Hidden until it is opened.'), press);
    await page.keyboard.type('## Folded heading');
    const folded = editorHeading(page, 'Folded heading');
    await expect(folded).toBeVisible();
    await press(editor.getByRole('button', { name: 'Hide content' }));
    await expect(folded).toBeHidden();

    await press(editor.getByText('Numbers'));
    await openOutline(page, press);
    const sheet = page.getByRole('dialog', { name: 'Outline' });
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Outline' })).toHaveCount(0);
    await expect(sheet.locator('.zre-outline__entry')).toHaveText([
      'A tour of the editor',
      'Text',
      'Lists',
      'Blocks',
      'Folded heading',
      'Tables',
      'Media',
      'Tabs, steps and slides',
      'Tiếng Việt',
    ]);

    await press(sheet.getByRole('button', { name: 'Folded heading' }));
    await expect(sheet).toBeHidden();
    await expect(folded).toBeInViewport();
    await expect(editor).toBeFocused();
    await expect.poll(() => caretAtStart(folded)).toBe(true);
  });
});

test.describe('on a phone', () => {
  test.beforeEach(({ phone }) => {
    test.skip(!phone, 'the outline on a phone');
  });

  test('a sheet: a tap while typing takes the caret to the heading', async ({ page, press }) => {
    const editor = documentEditor(page);
    await press(editor.getByText('Numbers'));
    await openOutline(page, press);
    const sheet = page.getByRole('dialog', { name: 'Outline' });
    await expect(sheet).toBeVisible();

    await press(sheet.getByRole('button', { name: 'Tables', exact: true }));
    await expect(sheet).toBeHidden();
    const tables = editorHeading(page, 'Tables');
    await expect(editor).toBeFocused();
    await expect.poll(() => caretAtStart(tables)).toBe(true);
    await expect.poll(() => topOf(tables)).toBeLessThan(80);
  });

  test('with a block selected and the keyboard down, a tap scrolls there and leaves it down', async ({
    page,
    press,
  }) => {
    const editor = documentEditor(page);
    await press(editor.getByRole('img', { name: 'Mountains at dawn' }));
    // The picture's own row; Back leads to the text row and More, the picture still selected.
    await press(page.getByRole('button', { name: 'Back', exact: true }));
    await openOutline(page, press);
    const sheet = page.getByRole('dialog', { name: 'Outline' });
    await expect(sheet).toBeVisible();

    await press(sheet.getByRole('button', { name: 'Text', exact: true }));
    await expect(sheet).toBeHidden();
    const heading = editorHeading(page, 'Text');
    await expect.poll(() => topOf(heading)).toBeLessThan(80);
    expect(await topOf(heading)).toBeGreaterThanOrEqual(0);
    await expect(editor).not.toBeFocused();
    await expect(page.getByRole('button', { name: 'Hide keyboard' })).toBeHidden();
    await expect(editor.locator('.ProseMirror-selectednode')).toHaveCount(1);
  });
});
