import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';

import type { EditorNotice } from '../models/editor-notice.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';

import { chipPastedLink } from './link-chips.js';
import { trackChanges } from './track-changes.js';
import { undoState } from './y-keys.js';

const TASK = 'https://example.com/tasks/t-1';

// A live note: a real Yjs document, whose undo manager (y-tiptap's) keeps
// the steps. It merges every change within 500 ms of the one before into one
// step, adjacent or not, unless told the step is over.
describe('a pasted link made its chip in a live note', () => {
  let editor: Editor;
  const said: (EditorNotice | null)[] = [];
  const options = {
    host: () => ({}),
    translate: () => (_key: string, english: string) => english,
    notify: (notice: EditorNotice | null) => said.push(notice),
  };
  const provider: ReferenceProvider = {
    search: () => Promise.resolve([]),
    resolve: () => Promise.resolve({ 't-1': { access: true, label: 'Plan the launch' } }),
    parseUrl: (url) => (url === TASK ? 't-1' : null),
  };

  beforeEach(() => {
    said.length = 0;
    editor = new Editor({
      element: document.createElement('div'),
      extensions: [
        ...createSchemaExtensions({ undoRedo: false }),
        Collaboration.configure({ document: new Y.Doc(), field: 'zdoc' }),
      ],
    });
    editor.commands.insertContent('See ');
    // What was typed before is a step of its own.
    undoState(editor.state)?.undoManager.stopCapturing();
  });

  afterEach(() => editor.destroy());

  const line = () =>
    (editor.getJSON() as JSONContent).content?.[0]?.content?.map((node) => node.attrs?.['id'] ?? node.text);

  /** The task's link pasted at the end of the line, as the paste puts it in, and handed on. */
  const paste = () => {
    const end = editor.state.doc.content.size - 1;
    const changes = trackChanges(editor);
    editor.commands.insertContentAt(end, {
      type: 'text',
      text: TASK,
      marks: [{ type: 'link', attrs: { href: TASK } }],
    });
    chipPastedLink(
      editor,
      { text: TASK, host: { references: { task: provider } }, at: { from: end, to: end }, changes },
      options,
    );
  };

  it("keeps what is typed right after the chip out of its undo step: Yjs's undo takes that back first", async () => {
    paste();
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(line()).toEqual(['See ', 't-1']);
    // At once, within Yjs's 500 ms for one step.
    editor.commands.insertContent(' now');
    expect(line()).toEqual(['See ', 't-1', ' now']);

    editor.commands.undo();
    expect(line()).toEqual(['See ', 't-1']);
    editor.commands.undo();
    expect(line()).toEqual(['See ', TASK]);
  });

  it("keeps what is typed right after the notice's Undo out of its step too", async () => {
    paste();
    await vi.waitFor(() => expect(said).toHaveLength(1));
    // Later than Yjs's 500 ms would merge, so that the step is the chip's alone either way.
    undoState(editor.state)?.undoManager.stopCapturing();
    said[0]?.action?.run({ refocus: false });
    expect(line()).toEqual(['See ', TASK]);
    editor.commands.insertContent(' now');

    editor.commands.undo();
    expect(line()).toEqual(['See ', TASK]);
    editor.commands.undo();
    expect(line()).toEqual(['See ', 't-1']);
  });
});
