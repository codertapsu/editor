import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

// A press anywhere on the dock keeps the text's focus, as a press on one of its
// buttons does: between and around them, on its edges and on a divider. On a
// phone, a press that moved focus would put the dock and the keyboard away. A
// field inside the dock still takes a press, or it could never take a caret.

/** Waits on real timers: React schedules its commits, Tiptap focuses in a frame. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Pressed as a finger or the mouse presses, the default being to move focus to what is pressed, or the page. */
const pressed = (target: Element) =>
  ['pointerdown', 'mousedown'].map((type) => {
    const press = new Event(type, { bubbles: true, cancelable: true });
    target.dispatchEvent(press);

    return press.defaultPrevented;
  });

describe('the dock', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const dock = (): HTMLElement | null => document.querySelector<HTMLElement>('.zre-dock');

  async function mount() {
    mounted = mountEditor(element, { defaultValue: '<p>Một hai</p>', profile: 'note' });
    await until(() => dock()?.querySelector('.zre-dock__divider') != null);
  }

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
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
    element.remove();
    document.body.replaceChildren();
  });

  it("keeps the text's focus on a press between or around its buttons, or on a divider", async () => {
    await mount();

    expect(pressed(dock()!)).toEqual([true, true]);
    expect(pressed(dock()!.querySelector('.zre-dock__row')!)).toEqual([true, true]);
    expect(pressed(dock()!.querySelector('.zre-dock__divider')!)).toEqual([true, true]);
    // Its buttons, as ever.
    expect(pressed(dock()!.querySelector('button')!)).toEqual([true, true]);
  });

  it('lets a press on a field inside it focus the field', async () => {
    await mount();
    const row = dock()!.querySelector('.zre-dock__row')!;
    const input = row.appendChild(document.createElement('input'));
    const area = row.appendChild(document.createElement('textarea'));
    const choice = row.appendChild(document.createElement('select'));
    const editable = row.appendChild(document.createElement('div'));
    editable.setAttribute('contenteditable', 'true');
    const inside = editable.appendChild(document.createElement('span'));
    const closed = row.appendChild(document.createElement('div'));
    closed.setAttribute('contenteditable', 'false');

    expect(pressed(input)).toEqual([false, false]);
    expect(pressed(area)).toEqual([false, false]);
    expect(pressed(choice)).toEqual([false, false]);
    expect(pressed(inside)).toEqual([false, false]);
    // What cannot be edited is no field.
    expect(pressed(closed)).toEqual([true, true]);
  });
});
