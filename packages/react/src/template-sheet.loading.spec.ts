// The template sheet's code (use-templates.tsx): one load for the page, which
// every editor on it shares, forgotten when it fails, so that the next press
// loads it again. What an editor shows meanwhile is templates-loading.spec.ts's.
import { loadTemplateSheet } from './use-templates.js';

/** How many times the chunk was asked for: the first fails, as offline. */
const chunk = vi.hoisted(() => ({ asked: 0 }));

vi.mock('./mobile/template-sheet.js', async (importOriginal) => {
  chunk.asked += 1;
  if (chunk.asked === 1) {
    throw new Error('offline');
  }

  return importOriginal();
});

it('is one load for the page, forgotten when it fails, so the next press loads it again', async () => {
  const first = loadTemplateSheet();
  expect(loadTemplateSheet()).toBe(first);
  // Vitest wraps what the mock throws in an error of its own.
  await expect(first).rejects.toThrow();

  const again = loadTemplateSheet();
  expect(again).not.toBe(first);
  await expect(again).resolves.toHaveProperty('TemplateSheet');
  expect(loadTemplateSheet()).toBe(again);
  expect(chunk.asked).toBe(2);
});
