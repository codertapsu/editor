// The editor goes while the template sheet's code is on the way: it lets go
// of the place the sheet was opened at, so the load failing after that
// touches nothing, neither the note nor the notice. What an editor shows
// while the code loads, or fails to, is templates-loading.spec.ts's.
import type { Editor } from '@tiptap/react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

import type { InsertPlace } from './models/insert-place.model.js';
import { useTemplates } from './use-templates.js';

// act() flushes React's renders and effects in place.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The chunk's load, held until the spec fails it, as a connection lost on the way would. */
const chunk = vi.hoisted(() => ({ fail: null as (() => void) | null }));
vi.mock('./mobile/template-sheet.js', async () => {
  await new Promise<void>((resolve) => {
    chunk.fail = resolve;
  });
  throw new Error('offline');
});

it('lets go of the place it was opened at as the editor goes: a load failing after touches nothing', async () => {
  const notify = vi.fn<(text: string | null) => void>();
  // What giving the place up would reach: the editor taking "/query" out.
  const deleteRange = vi.fn(() => ({ run: () => true }));
  const editor = { isDestroyed: false, isEditable: true, chain: () => ({ deleteRange }) } as unknown as Editor;
  const place: InsertPlace = { range: vi.fn(() => ({ from: 1, to: 6 })), stop: vi.fn() };
  let show: (at: InsertPlace) => void = () => undefined;
  function Entries() {
    ({ show } = useTemplates(editor, {
      provider: { list: () => Promise.resolve([]) },
      title: undefined,
      savable: true,
      markdown: null,
      editable: true,
      fullScreen: false,
      container: document.body,
      allowedSchema: () => 2,
      notify,
      translate: (_key, english) => english,
    }));

    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Entries)));
  await act(async () => show(place));
  // The chunk asked for, and on its way.
  await vi.waitFor(() => expect(chunk.fail).toBeTypeOf('function'));

  act(() => root.unmount());
  expect(place.stop).toHaveBeenCalledTimes(1);
  chunk.fail?.();
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(place.range).not.toHaveBeenCalled();
  expect(deleteRange).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});
