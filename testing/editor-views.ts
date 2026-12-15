/**
 * Vitest setup for specs that build editors: a spec file fails if an editor
 * view it changed is still alive when the file ends, naming the test that
 * built it. A view left alive keeps timers (its DOM observer flushes 20 ms
 * after a change) that can fire once the file's jsdom is gone, and fail
 * whichever file is running then, one run in many.
 */
import { EditorView } from '@tiptap/pm/view';
import { afterAll, expect } from 'vitest';

const changed = new Map<EditorView, string>();
const updateState = EditorView.prototype.updateState;

EditorView.prototype.updateState = function (this: EditorView, state) {
  if (!changed.has(this)) {
    changed.set(this, expect.getState().currentTestName ?? 'outside a test');
  }
  updateState.call(this, state);
};

afterAll(async () => {
  // Tiptap's useEditor destroys an unmounted editor on a timer, so that a
  // StrictMode remount can keep it: let that run first.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const alive = [...changed].filter(([view]) => !view.isDestroyed).map(([, test]) => test);

  expect(alive, 'editors left alive: destroy every editor a test builds').toEqual([]);
});
