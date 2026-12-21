import type { Editor, JSONContent } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';
import type { ReferenceState } from './models/reference-state.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React commits, the chunks load, resolve answers. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const TASK = 'https://example.com/tasks/t-1';

// Its own file, so that its modules are fresh: no chip has been drawn on
// this page before, and what reads resolve's answers for chips has not
// loaded. The pasted link's own code learns the task's state first.
describe('a pasted link, on a page where no chip was drawn before', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null = null;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  it('draws its chip as resolve says the task is: done, struck through', async () => {
    const resolve = vi.fn(() =>
      Promise.resolve<Record<string, ReferenceState>>({ 't-1': { access: true, label: 'Ship it', status: 'done' } }),
    );
    const provider: ReferenceProvider = {
      search: () => Promise.resolve([]),
      resolve,
      parseUrl: (url) => (url === TASK ? 't-1' : null),
    };
    element = document.body.appendChild(document.createElement('div'));
    const content: JSONContent[] = [{ type: 'paragraph', content: [{ type: 'text', text: 'See ' }] }];
    mounted = mountEditor(element, {
      host: { references: { task: provider } },
      profile: 'note',
      defaultValue: { type: 'doc', content },
    });
    await until(() => mounted?.handle != null);
    const editor = (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
    editor.commands.setTextSelection(5);
    const chip = () => element.querySelector<HTMLElement>('.ProseMirror [data-type="mention"]');

    editor.view.pasteText(
      TASK,
      Object.assign(new Event('paste'), { clipboardData: null }) as unknown as ClipboardEvent,
    );
    await until(() => chip() !== null);
    await until(() => chip()?.classList.contains('zre-chip--done') === true);

    expect(chip()?.textContent).toContain('Ship it');
    // One question, its answer shared.
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});
