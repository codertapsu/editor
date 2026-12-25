import { documentEditor, expect, test } from './support';

test('a note prints by itself: its name and its text on paper, folded sections open, and the page back after', async ({
  page,
  press,
}) => {
  await page.addInitScript(() => {
    const printed = { times: 0 };
    Object.assign(window, { printed });
    window.print = () => {
      printed.times += 1;
    };
  });
  await page.goto('./');
  // What a common reset does, in a layer under every other: its !important wins over theirs.
  await page.addStyleTag({ content: '@layer reset { [hidden] { display: none !important; } }' });
  const editor = documentEditor(page);
  await press(editor.locator('p').first());
  await press(page.getByRole('button', { name: 'More options', exact: true }));
  await press(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: 'Print or save as PDF' }));
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { printed: { times: number } }).printed.times))
    .toBe(1);

  const paper = page.locator('.zdoc-print');
  await expect(paper).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(paper.locator('.zdoc-print__title')).toHaveText('A tour of the editor');
  await expect(paper.locator('h1, h2').last()).toBeVisible();
  await expect(editor).toBeHidden();
  // Nothing of the page around it, and nothing that cuts it off after a page.
  const drawn = await page.evaluate(() => {
    const seen = [...document.body.children].filter((each) => each.checkVisibility()).map((each) => each.className);
    const style = getComputedStyle(document.body);

    return { seen, overflow: style.overflow, enough: document.documentElement.scrollHeight >= 2000 };
  });
  expect(drawn).toEqual({ seen: ['zdoc-print'], overflow: 'visible', enough: true });
  const folded = paper.locator('details').first();
  await expect(folded).toHaveAttribute('open', '');

  await page.emulateMedia({ media: 'screen' });
  await expect(editor).toBeVisible();
  await press(editor.locator('p').first());
  await expect(paper).toHaveCount(0);
});
