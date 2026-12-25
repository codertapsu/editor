import type { Editor } from '@tiptap/core';

import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

async function until(check: () => boolean): Promise<void> {
  for (let waited = 0; !check(); waited += 10) {
    if (waited > 3000) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('print or save as PDF', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let print: ReturnType<typeof vi.fn<() => void>>;

  const tiptap = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const button = (label: string) => element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const entry = () => document.querySelector<HTMLButtonElement>('[data-item="print"]');
  const paper = () => document.querySelector('.zdoc-print')?.textContent;
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  const mount = async (host: EditorHost, props: RichEditorProps = {}) => {
    mounted = mountEditor(element, { host, profile: 'note', defaultValue: '<p>Kế hoạch</p>', ...props });
    await until(() => mounted?.handle != null);
  };
  const openMore = async () => {
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="find"]') !== null);
  };

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    print = vi.fn();
    vi.stubGlobal('print', print);
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    window.dispatchEvent(new Event('pointerdown'));
    mounted?.destroy();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('is in More options where the host lends it, and prints the text as it is now, under its name now', async () => {
    let title = 'Tuần trước';
    await mount({ title: () => ` ${title} `, print: () => Promise.resolve() });
    title = 'Tuần này';
    tiptap().commands.insertContentAt(9, ' mới');
    await openMore();
    expect(entry()?.textContent).toBe('Print or save as PDF');
    entry()!.click();

    await until(() => print.mock.calls.length === 1);
    expect(paper()).toBe('Tuần nàyKế hoạch mới');
    // With a mouse, the text has the focus again, as when More options closes.
    await until(() => document.activeElement === tiptap().view.dom);
  });

  it('is offered nowhere without it, nor in a comment', async () => {
    await mount({});
    await openMore();
    expect(entry()).toBeNull();
    expect(mounted?.handle?.print()).toBe(false);
    mounted?.destroy();

    await mount({ print: () => undefined }, { profile: 'comment' });
    expect(mounted?.handle?.print()).toBe(false);
    expect(print).not.toHaveBeenCalled();
  });

  it("prints from the host's own menu, also while the editor takes no edits", async () => {
    await mount({ print: () => undefined }, { readOnly: true });
    expect(mounted?.handle?.print()).toBe(true);
    await until(() => print.mock.calls.length === 1);
    expect(paper()).toBe('Kế hoạch');
  });

  it('says so when the host cannot bring in what it needs, however it fails, and tries again', async () => {
    const lend = vi
      .fn<NonNullable<EditorHost['print']>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementationOnce(() => {
        throw new Error('offline');
      })
      .mockReturnValue(undefined);
    await mount({ print: lend });
    for (const times of [1, 2]) {
      mounted?.handle?.print();
      await until(() => notice() === "Couldn't print. Check your connection and try again.");
      expect(lend).toHaveBeenCalledTimes(times);
    }
    expect(print).not.toHaveBeenCalled();
    mounted?.handle?.print();
    await until(() => print.mock.calls.length === 1);
  });
});
