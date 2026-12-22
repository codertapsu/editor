import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';

import { withChipView } from './chip-view.js';
import { awaitReference } from './reference-states.js';

// A file of its own: the chip view's code for resolve has not loaded yet
// here, as on a page that has drawn no chip with a provider before.

const WORDS = { noAccess: 'No access', done: 'done', closed: 'closed', overdue: 'Overdue' };
const chip = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});

describe('a chip whose answer is known before its code loads', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('draws that answer at once, asking nothing', async () => {
    const resolve = vi.fn(() =>
      Promise.resolve<Record<string, ReferenceState>>({ 't-1': { access: true, label: 'Ship it', status: 'done' } }),
    );
    const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve };
    // Asked and told elsewhere: a pasted link to it, say.
    const told = vi.fn();
    awaitReference(provider, 'task', 't-1', told);
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1));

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

    await vi.waitFor(() => expect(drawn()?.classList.contains('zre-chip--done')).toBe(true));
    expect(drawn()?.textContent).toBe('Ship it, done');
    expect(resolve).toHaveBeenCalledTimes(1);
    editor.destroy();
  });

  it('draws an answer a minute old at once, and asks for it again', async () => {
    // Both modules afresh: the chip view's code for resolve not loaded yet again.
    vi.resetModules();
    const chipView = await import('./chip-view.js');
    const states = await import('./reference-states.js');
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0));
    try {
      let again: (states: Record<string, ReferenceState>) => void = () => undefined;
      const resolve = vi.fn((_ids: readonly string[]) =>
        resolve.mock.calls.length === 1
          ? Promise.resolve<Record<string, ReferenceState>>({
              't-1': { access: true, label: 'Ship it', status: 'open' },
            })
          : new Promise<Record<string, ReferenceState>>((answer) => {
              again = answer;
            }),
      );
      const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve };
      const told = vi.fn();
      states.awaitReference(provider, 'task', 't-1', told);
      await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1));

      vi.setSystemTime(Date.now() + 61_000);
      const editor = new Editor({
        element: document.body.appendChild(document.createElement('div')),
        extensions: createSchemaExtensions({
          extend: {
            mention: (mention) =>
              chipView.withChipView(mention, {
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

      // The old answer drawn as its code comes, and asked for again meanwhile.
      await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(2));
      expect(resolve.mock.calls[1]?.[0]).toEqual(['t-1']);
      expect(drawn()?.textContent).toBe('Ship it');
      again({ 't-1': { access: true, label: 'Ship it', status: 'done' } });
      await vi.waitFor(() => expect(drawn()?.textContent).toBe('Ship it, done'));
      editor.destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});
