import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';

import { withChipView } from './chip-view.js';

// A file of its own: the chip view's code for resolve cannot be had the first time it is asked
// for (offline, say), and comes the next time. Each import counts.
const tries = vi.hoisted(() => ({ count: 0 }));
vi.mock('./reference-states.js', async (importOriginal) => {
  tries.count += 1;
  if (tries.count === 1) {
    throw new Error('offline');
  }

  return importOriginal();
});

const WORDS = { noAccess: 'No access', done: 'done', closed: 'closed', overdue: 'Overdue' };
const chip = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});

/** Lets an import fail or come, and an answer come back. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a chip whose code for resolve fails to load', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('keeps its stored label, and asks for the code again on its next need, then draws the answer', async () => {
    const resolve = vi.fn(() =>
      Promise.resolve<Record<string, ReferenceState>>({ 't-1': { access: true, label: 'Ship it', status: 'done' } }),
    );
    const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve };
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions({
        extend: {
          mention: (mention) =>
            withChipView(mention, {
              provider: () => provider,
              locale: () => 'en',
              words: () => WORDS,
              pressed: () => undefined,
              open: () => undefined,
              canOpen: () => false,
            }),
        },
      }),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [chip('task', 't-1', 'Ship')] }] },
    });
    const drawn = () => editor.view.dom.querySelector('[data-type="mention"]');

    // The code did not come: the chip shows what it was stored with, and nothing was asked.
    await vi.waitFor(() => expect(tries.count).toBe(1));
    await settle();
    await settle();
    expect(drawn()?.textContent).toBe('Ship');
    expect(resolve).not.toHaveBeenCalled();

    // Its next need, the editor taking focus, asks for the code again, which comes this time.
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    await vi.waitFor(() => expect(drawn()?.classList.contains('zre-chip--done')).toBe(true));
    expect(drawn()?.textContent).toBe('Ship it, done');
    expect(tries.count).toBe(2);
    expect(resolve).toHaveBeenCalledTimes(1);

    // In, and answered: the next focus asks for nothing.
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    await settle();
    expect(tries.count).toBe(2);
    expect(resolve).toHaveBeenCalledTimes(1);
    editor.destroy();
  });
});
