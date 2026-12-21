import type { Editor, JSONContent } from '@tiptap/core';

import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';
import { mountEditor } from './mount-editor.js';

// The row's chunk loads only while `code.row` allows (offline, say, until
// then); the chunk Change opens never does. Each counts its tries.
const code = vi.hoisted(() => ({ row: false, rowTries: 0, flowsTries: 0 }));
vi.mock('./mobile/chip-row.js', async (importOriginal) => {
  code.rowTries += 1;
  if (!code.row) {
    throw new Error('offline');
  }

  return importOriginal();
});
vi.mock('./chip-flows.js', () => {
  code.flowsTries += 1;
  throw new Error('offline');
});

/** Waits on real timers: React commits, the imports fail or load. */
async function until(check: () => boolean, attempts = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === attempts) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const chip = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { id, label, kind },
});

const UNAVAILABLE = "Couldn't open this. Check your connection and try again.";

describe('a chip’s row, and its Change, whose code cannot load', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const mount = async (content: JSONContent[], host: EditorHost) => {
    mounted = mountEditor(element, { host, profile: 'note', defaultValue: { type: 'doc', content } });
    await until(() => mounted?.handle != null);

    return editorOf();
  };
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const dockButton = (label: string) =>
    element.querySelector<HTMLButtonElement>(`.zre-dock button[aria-label="${label}"]`);
  const rowLabels = () =>
    Array.from(element.querySelectorAll('.zre-dock__row button'), (button) => button.getAttribute('aria-label'));
  const chips = () => Array.from(element.querySelectorAll<HTMLElement>('.ProseMirror [data-type="mention"]'));
  const press = (target: HTMLElement | undefined) =>
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

  it('says so and keeps the text row; the next tap asks again, and Remove then needs nothing more', async () => {
    const editor = await mount([p(text('Xem '), chip('task', 't-1', 'Plan the launch'), text(' nhé'))], {});
    press(chips()[0]);
    await until(() => notice() === UNAVAILABLE);

    // The text row, with the chip's button to ask again.
    expect(rowLabels()).not.toContain('Remove');
    expect(dockButton('Plan the launch: options')).not.toBeNull();
    const tries = code.rowTries;
    expect(tries).toBeGreaterThan(0);

    code.row = true;
    dockButton('Plan the launch: options')?.click();
    await until(() => rowLabels().includes('Remove'));
    expect(code.rowTries).toBe(tries + 1);
    expect(rowLabels()).toEqual(['Back', 'Remove']);

    // Remove, though the flows' chunk never loads.
    dockButton('Remove')?.click();
    await until(() => chips().length === 0);
    expect(editor.getText()).toBe('Xem nhé');
  });

  it('says so for Change, changes nothing, and the next press tries again', async () => {
    code.row = true;
    const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve: () => Promise.resolve({}) };
    const editor = await mount([p(text('Xem '), chip('task', 't-1', 'Plan the launch'))], {
      references: { task: provider },
    });
    press(chips()[0]);
    await until(() => dockButton('Change') !== null);
    // The row asked for that chunk as it came up, in vain.
    await until(() => code.flowsTries === 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const tries = code.flowsTries;
    dockButton('Change')?.click();
    await until(() => notice() === UNAVAILABLE);

    expect(code.flowsTries).toBe(tries + 1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(editor.getText()).toBe('Xem @Plan the launch');
    dockButton('Change')?.click();
    await until(() => code.flowsTries === tries + 2);
  });
});
