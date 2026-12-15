import type { JSONContent } from '@tiptap/core';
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
