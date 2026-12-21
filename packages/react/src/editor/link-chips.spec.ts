import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, Extension, type JSONContent } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

import type { EditorNotice } from '../models/editor-notice.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';

import { chipPastedLink } from './link-chips.js';
import { trackChanges } from './track-changes.js';

const TASK = 'https://example.com/tasks/t-1';

const stopCapturing = vi.fn();
// Made once, as y-tiptap makes its own: a second key of the name would be named "y-undo$1".
const Y_UNDO_KEY = new PluginKey('y-undo');
/** A live note's undo, as y-tiptap keeps it: Yjs's undo manager in the state of its key "y-undo". */
const LiveUndo = Extension.create({
  name: 'liveUndo',
  addProseMirrorPlugins: () => [
    new Plugin({
      key: Y_UNDO_KEY,
      state: { init: () => ({ undoManager: { stopCapturing } }), apply: (_tr, value) => value },
    }),
  ],
});

describe('chipPastedLink', () => {
  let editor: Editor;
  const said: (EditorNotice | null)[] = [];
  const options = {
    host: () => ({}),
    translate: () => (_key: string, english: string) => english,
    notify: (notice: EditorNotice | null) => said.push(notice),
  };
  const provider: () => ReferenceProvider = () => ({
    search: () => Promise.resolve([]),
    resolve: () => Promise.resolve({ 't-1': { access: true, label: 'Plan the launch' } }),
    parseUrl: (url) => (url === TASK ? 't-1' : null),
  });

  beforeEach(() => {
    said.length = 0;
    stopCapturing.mockClear();
    editor = new Editor({
      element: document.createElement('div'),
      extensions: [...createSchemaExtensions(), LiveUndo],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'See ' }] }] },
    });
  });

  afterEach(() => editor.destroy());

  /** The task's link pasted at the end of the line, as the paste puts it in, and handed on. */
  const paste = (from: ReferenceProvider) => {
    const end = editor.state.doc.content.size - 1;
    const changes = trackChanges(editor);
    editor.commands.insertContentAt(end, {
      type: 'text',
      text: TASK,
      marks: [{ type: 'link', attrs: { href: TASK } }],
    });
    chipPastedLink(
      editor,
      { text: TASK, host: { references: { task: from } }, at: { from: end, to: end }, changes },
      options,
    );
  };
  const line = () =>
    (editor.getJSON() as JSONContent).content?.[0]?.content?.map((node) => node.attrs?.['id'] ?? node.text);
  const undo = () => said[0]?.action?.run({ refocus: false });

  it('leaves the chip where the editor no longer takes edits, and its notice goes', async () => {
    paste(provider());
    await vi.waitFor(() => expect(said).toHaveLength(1));
    editor.setEditable(false);

    undo();
    expect(line()).toEqual(['See ', 't-1']);
    expect(said.at(-1)).toBeNull();
  });

  it('leaves a chip changed since alone', async () => {
    paste(provider());
    await vi.waitFor(() => expect(said).toHaveLength(1));
    editor.commands.command(({ tr }) => {
      tr.setNodeAttribute(5, 'id', 't-2');

      return true;
    });

    undo();
    expect(line()).toEqual(['See ', 't-2']);
    expect(said.at(-1)).toBeNull();
  });

  it('follows only the latest chip a paste made: only its notice offers Undo', async () => {
    const on = vi.spyOn(editor, 'on');
    const off = vi.spyOn(editor, 'off');
    const tasks = provider();
    paste(tasks);
    await vi.waitFor(() => expect(said).toHaveLength(1));
    paste(tasks);
    await vi.waitFor(() => expect(said).toHaveLength(2));

    const removed = new Set(off.mock.calls.filter(([name]) => name === 'transaction').map(([, listener]) => listener));
    const listening = on.mock.calls.filter(([name, listener]) => name === 'transaction' && !removed.has(listener));
    expect(line()).toEqual(['See ', 't-1', 't-1']);
    expect(listening).toHaveLength(1);
  });

  it('waits for a word being composed to end, then makes the chip', async () => {
    const { dom } = editor.view;
    dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    expect(editor.view.composing).toBe(true);
    paste(provider());
    // Resolve has answered: the chip waits all the same.
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(line()).toEqual(['See ', TASK]);
    expect(said).toEqual([]);

    dom.dispatchEvent(new CompositionEvent('compositionend', { data: '' }));
    expect(editor.view.composing).toBe(false);
    // ProseMirror reads the composed word in first.
    expect(line()).toEqual(['See ', TASK]);
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(line()).toEqual(['See ', 't-1']);
  });

  it('makes it at the first change after a composition that ended with no compositionend', async () => {
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    paste(provider());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(said).toEqual([]);

    // Ended as ProseMirror ends one by itself, on a key the keyboard did not compose, say.
    (editor.view as unknown as { input: { composing: boolean } }).input.composing = false;
    editor.commands.insertContentAt(1, 'So: ');
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(line()).toEqual(['So: See ', 't-1']);
  });

  it("closes a live note's undo step before the chip and after it, and so around Undo", async () => {
    paste(provider());
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(stopCapturing).toHaveBeenCalledTimes(2);

    undo();
    expect(line()).toEqual(['See ', TASK]);
    expect(stopCapturing).toHaveBeenCalledTimes(4);
  });
});
