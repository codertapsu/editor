import type { Editor as CoreEditor, JSONContent } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';
import { mountEditor } from './mount-editor.js';
import { useReferences } from './use-references.js';

// act() flushes React's renders and effects in place.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The chips' own chunk cannot be had (offline, say): importing it fails, and
// each try is counted.
const code = vi.hoisted(() => ({ tries: 0 }));
vi.mock('./chip-flows.js', () => {
  code.tries += 1;
  throw new Error('offline');
});

type References = ReturnType<typeof useReferences>;

const UNAVAILABLE = "Couldn't open this. Check your connection and try again.";

/** Waits on real timers: React commits, the imports fail. */
async function until(check: () => boolean, attempts = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === attempts) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('chips whose code cannot load', () => {
  let root: Root;
  const seen: { references?: References } = {};
  const notify = vi.fn<(message: string | null) => void>();

  function Harness() {
    // No editor method is reached before the code loads: an empty one will do.
    seen.references = useReferences({} as Editor, {
      host: {},
      profile: 'note',
      people: undefined,
      picked: () => undefined,
      container: document.body,
      touch: false,
      locale: () => 'en',
      notify,
      translate: (_key, english) => english,
    });

    return null;
  }

  beforeEach(async () => {
    notify.mockClear();
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness)));
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('let go of the place an entry was asked at, draw nothing, and say so', async () => {
    const stop = vi.fn();
    seen.references?.insert({ kind: 'date' }, { range: () => ({ from: 1, to: 1 }), stop });

    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(seen.references?.view).toBeNull();
    expect(seen.references?.sheetOpen).toBe(false);
    expect(notify).toHaveBeenCalledWith(UNAVAILABLE);
  });
});

describe('an entry from "/" whose code cannot load', () => {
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

  const text = (value: string): JSONContent => ({ type: 'text', text: value });
  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: CoreEditor }).editor;
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const option = (label: string) =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((each) =>
      each.textContent?.includes(label),
    );

  it('takes out the "/query" typed for it, as every "/" command does, and says so; the next press tries again', async () => {
    const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve: () => Promise.resolve({}) };
    mounted = mountEditor(element, {
      host: { references: { task: provider } },
      profile: 'note',
      defaultValue: { type: 'doc', content: [{ type: 'paragraph', content: [text('Xem')] }] },
    });
    await until(() => mounted?.handle != null);
    const editor = editorOf();
    // The caret after "Xem".
    editor.commands.setTextSelection(4);
    // The "/" list shows while the editor has focus.
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    editor.view.dispatch(editor.state.tr.insertText(' /task'));
    await until(() => option('Link a task') !== undefined);
    // Listing it asked for the code, in vain.
    await until(() => code.tries > 0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const tries = code.tries;

    option('Link a task')?.click();
    await until(() => notice() === UNAVAILABLE);
    expect(code.tries).toBe(tries + 1);
    expect(editor.state.doc.firstChild?.textContent).toBe('Xem ');
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    // Typed again, it asks again.
    editor.view.dispatch(editor.state.tr.insertText('/task'));
    await until(() => option('Link a task') !== undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const again = code.tries;
    option('Link a task')?.click();
    await until(() => code.tries === again + 1);
    await until(() => editor.state.doc.firstChild?.textContent === 'Xem ');
  });
});
