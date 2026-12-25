import type { Locator, Page } from '@playwright/test';

import { documentEditor, expect, newLineAfter, type Press, test } from './support';

// A task the playground's "Create task" made of a to-do is that to-do's own (apps/playground/src/host.ts):
// ticked together, three seconds after the last press, over a made-up server that takes a third of one.
// `?tick=refuse`, `elsewhere` and `fail` in the address make it say no.

/** How long a tick waits before it is passed on, and the server's pause after it. */
const PASSED_ON = 3_000 + 300;

const notice = (page: Page): Locator => page.locator('.zre', { has: documentEditor(page) }).locator('.zre__notice');

/** A new to-do after the sample's last heading, and the task made of it: its box, what is pressed for it, and its task's chip. */
async function todoWithTask(
  page: Page,
  press: Press,
): Promise<{ item: Locator; box: Locator; tick: Locator; task: Locator }> {
  await newLineAfter(documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' }), press);
  await page.keyboard.type('[ ] Order the cake');
  await press(page.locator('.zre-dock__row').getByRole('button', { name: 'Create task', exact: true }));
  const item = documentEditor(page).locator('[data-type="taskList"] li', { hasText: 'Order the cake' });
  const task = item.locator('.zre-chip--task');
  await expect(task).toHaveText('Order the cake');

  // The box is drawn by its label, which takes the press.
  return { item, box: item.getByRole('checkbox'), tick: item.locator('label').first(), task };
}

test('a to-do and the task made of it are ticked together, and a slip is never passed on', async ({ page, press }) => {
  await page.goto('./');
  const { item, box, tick, task } = await todoWithTask(page, press);
  // What it is of the to-do is known once the task was asked about.
  await page.waitForTimeout(900);

  await press(tick);
  await expect(box).toBeChecked();
  await press(tick);
  await expect(box).not.toBeChecked();
  await page.waitForTimeout(PASSED_ON + 400);
  await expect(task).toHaveText('Order the cake');

  await press(tick);
  await expect(task).toHaveText('Order the cake, done');
  await expect(task).toHaveClass(/zre-chip--done/);
  await expect(item).toHaveAttribute('data-checked', 'true');
  await expect(item.locator('p').first()).toHaveCSS('text-decoration-line', 'line-through');

  await press(tick);
  await expect(task).toHaveText('Order the cake');
  await expect(box).not.toBeChecked();
  await expect(notice(page)).toHaveText('');
});

test('where the task can only be changed on its own page, the tick goes back and the way there is offered', async ({
  page,
  phone,
  press,
}) => {
  await page.goto('./?tick=elsewhere');
  const { box, tick } = await todoWithTask(page, press);
  await page.waitForTimeout(900);

  await press(tick);
  await expect(box).toBeChecked();
  await expect(notice(page)).toContainText('This task can only be changed on its own page.');
  await expect(box).not.toBeChecked();
  // Beside the notice, or in the bar at the bottom of a phone's screen.
  await press(page.locator(phone ? '.zre-undo-bar .zre-undo' : '.zre__notices .zre-undo'));
  await expect(page.locator('#pg-notice')).toHaveText('An app would open the task “Order the cake” here.');
});
