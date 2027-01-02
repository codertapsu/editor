import type { Editor, JSONContent } from '@tiptap/core';
import type { MockInstance } from 'vitest';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProfile } from './models/rich-editor-profile.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const textOf = (doc: JSONContent | undefined): string =>
  (doc?.content ?? []).map((node) => (node.text ?? '') + textOf(node)).join('');

describe('mountEditor', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const doc = (): HTMLElement | null => element.querySelector('.ProseMirror');

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
  });

  it('draws the editor in the element, in a zre-host, and hands over its handle', async () => {
    const onReady = vi.fn();
    mounted = mountEditor(element, { defaultValue: '<p>Xin chào</p>', ariaLabel: 'Ghi chú', onReady });
    await until(() => mounted?.handle != null);

    const host = element.querySelector('.zre-host');
    expect(host?.parentElement).toBe(element);
    expect(host?.hasAttribute('data-read-only')).toBe(false);
    expect(doc()?.getAttribute('contenteditable')).toBe('true');
    expect(doc()?.getAttribute('aria-label')).toBe('Ghi chú');
    expect(doc()?.textContent).toBe('Xin chào');
    expect(onReady).toHaveBeenLastCalledWith(mounted.handle);
  });

  it('reports each change, and takes new props without building the editor anew', async () => {
    const onChange = vi.fn<(doc: JSONContent) => void>();
    mounted = mountEditor(element, { defaultValue: 'Một', onChange });
    await until(() => mounted?.handle != null);
    const built = doc();

    expect(mounted.handle?.insertContent({ type: 'paragraph', content: [{ type: 'text', text: 'Hai' }] })).toBe(
      'inserted',
    );
    expect(textOf(onChange.mock.lastCall?.[0])).toBe('MộtHai');

    mounted.update({ readOnly: true, className: 'notes' });
    await until(() => element.querySelector('.zre-host')?.hasAttribute('data-read-only') === true);
    expect(element.querySelector('.zre-host')?.className).toBe('zre-host notes');
    expect(doc()?.getAttribute('contenteditable')).toBe('false');
    expect(doc()).toBe(built);
  });

  it("puts a host's lines in at a step's title as a paste would go in: the first joins it, the rest goes under it", async () => {
    const line = (text: string, type = 'paragraph'): JSONContent => ({ type, content: [{ type: 'text', text }] });
    const step = (...content: JSONContent[]): JSONContent => ({ type: 'step', content });
    const steps = (...content: JSONContent[]) => ({ type: 'doc', content: [{ type: 'steps', content }, line('End')] });
    mounted = mountEditor(element, { defaultValue: steps(step(line('Title', 'stepTitle'), line('Body'))) });
    await until(() => mounted?.handle != null);
    const { editor } = doc() as HTMLElement & { editor: Editor };
    editor.view.focus();
    editor.commands.setTextSelection(5);

    expect(mounted.handle?.insertContent([line('One'), line('Two')])).toBe('inserted');
    expect(editor.getJSON()).toMatchObject(steps(step(line('TiOnetle', 'stepTitle'), line('Two'), line('Body'))));
    // Words alone go where the caret is.
    editor.commands.setTextSelection(3);
    expect(mounted.handle?.insertContent('So ')).toBe('inserted');
    expect(editor.state.doc.textContent).toBe('So TiOnetleTwoBodyEnd');
  });

  it('takes edits, and stops, in the same change of the page that draws it read-only or not', async () => {
    mounted = mountEditor(element, { defaultValue: '<p>Một</p>' });
    await until(() => mounted?.handle != null);
    // Each batch a MutationObserver is given holds the changes of one turn of
    // the page. A key pressed between two would edit an editor drawn read-only.
    const batches: string[][] = [];
    const observer = new MutationObserver((records) =>
      batches.push(records.map((record) => record.attributeName ?? '').sort()),
    );
    observer.observe(element, { subtree: true, attributeFilter: ['contenteditable', 'data-readonly'] });
    try {
      mounted.update({ readOnly: true });
      await until(() => doc()?.getAttribute('contenteditable') === 'false');
      mounted.update({ readOnly: false });
      await until(() => doc()?.getAttribute('contenteditable') === 'true');
      // Whatever would follow in a turn of its own.
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(batches).toEqual([
        ['contenteditable', 'data-readonly'],
        ['contenteditable', 'data-readonly'],
      ]);
    } finally {
      observer.disconnect();
    }
  });

  it('reports no change as it starts or stops taking edits, which is no edit', async () => {
    const onChange = vi.fn();
    mounted = mountEditor(element, { defaultValue: '<p>Một</p>', onChange });
    await until(() => mounted?.handle != null);
    onChange.mockClear();

    for (const [props, editable] of [
      [{ readOnly: true }, 'false'],
      [{ readOnly: false }, 'true'],
      [{ ready: false }, 'false'],
      [{ ready: true }, 'true'],
    ] as const) {
      mounted.update(props);
      await until(() => doc()?.getAttribute('contenteditable') === editable);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes the editor out on destroy, says so through onReady, and then ignores every call', async () => {
    const onReady = vi.fn();
    mounted = mountEditor(element, { onReady });
    await until(() => mounted?.handle != null);

    mounted.destroy();
    expect(element.childElementCount).toBe(0);
    expect(onReady).toHaveBeenLastCalledWith(null);
    expect(mounted.handle).toBeNull();

    mounted.update({ readOnly: true });
    mounted.destroy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(element.childElementCount).toBe(0);
  });

  describe('when the editor breaks', () => {
    let logged: MockInstance<typeof console.error>;

    // React reports an error its boundary caught on the console too.
    beforeEach(() => {
      logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => logged.mockRestore());

    it('shows a notice in its place, and Retry builds it anew from the last document it reported', async () => {
      const onError = vi.fn();
      mounted = mountEditor(element, { defaultValue: 'Một', onError });
      await until(() => mounted?.handle != null);
      mounted.handle?.insertContent({ type: 'paragraph', content: [{ type: 'text', text: 'Hai' }] });

      // A profile the editor does not know breaks its drawing.
      mounted.update({ profile: 'no-such-profile' as RichEditorProfile });
      await until(() => element.querySelector('.zre-error') !== null);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.lastCall?.[0]).toBeInstanceOf(TypeError);
      expect(doc()).toBeNull();
      expect(element.querySelector('.zre-error')?.getAttribute('role')).toBe('alert');

      mounted.update({ profile: 'note' });
      element.querySelector<HTMLButtonElement>('.zre-error__retry')?.click();
      await until(() => doc() !== null);
      expect(doc()?.textContent).toBe('MộtHai');
      expect(element.querySelector('.zre-error')).toBeNull();
    });
  });
});
