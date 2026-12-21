import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';

import { pastedLinks } from './editor/pasted-links.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';

// What makes a pasted link its chip cannot be had (offline, say): importing it fails, each time.
const imports = vi.hoisted(() => ({ tried: 0 }));
vi.mock('./editor/link-chips.js', () => {
  imports.tried += 1;
  throw new Error('offline');
});

const TASK = 'https://example.com/tasks/t-1';

describe('a pasted link whose chip code cannot load', () => {
  let editor: Editor;

  afterEach(() => editor.destroy());

  it('stays a link, and the document is no longer followed for it', async () => {
    const resolve = vi.fn(() => Promise.resolve({ 't-1': { access: true, label: 'Plan the launch' } }));
    const provider: ReferenceProvider = { search: () => Promise.resolve([]), resolve, parseUrl: () => 't-1' };
    const notify = vi.fn();
    editor = new Editor({
      element: document.createElement('div'),
      extensions: [
        ...createSchemaExtensions(),
        pastedLinks({ host: () => ({ references: { task: provider } }), translate: () => (_key, en) => en, notify }),
      ],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'See ' }] }] },
    });
    editor.commands.setTextSelection(5);
    const on = vi.spyOn(editor, 'on');
    const off = vi.spyOn(editor, 'off');

    editor.view.pasteText(
      TASK,
      Object.assign(new Event('paste'), { clipboardData: null }) as unknown as ClipboardEvent,
    );

    const follow = on.mock.calls.find(([event]) => event === 'transaction')?.[1];
    expect(follow).toBeDefined();
    await vi.waitFor(() => expect(off).toHaveBeenCalledWith('transaction', follow));
    expect(editor.getText()).toBe(`See ${TASK}`);
    expect(resolve).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(imports.tried).toBe(1);

    // The next such paste asks for the code again.
    editor.view.pasteText(
      ` ${TASK}`,
      Object.assign(new Event('paste'), { clipboardData: null }) as unknown as ClipboardEvent,
    );
    await vi.waitFor(() => expect(imports.tried).toBe(2));
  });

  it('is never asked for, nor the document followed, for a paste that cannot be such a link', async () => {
    const tasks: ReferenceProvider = {
      search: () => Promise.resolve([]),
      resolve: () => Promise.resolve({}),
      parseUrl: () => 't-1',
    };
    let host: EditorHost = { references: { task: tasks } };
    editor = new Editor({
      element: document.createElement('div'),
      extensions: [
        ...createSchemaExtensions(),
        pastedLinks({ host: () => host, translate: () => (_key, en) => en, notify: () => undefined }),
      ],
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'See ' }] },
          { type: 'codeBlock', content: [{ type: 'text', text: 'let a = 1;' }] },
        ],
      },
    });
    const on = vi.spyOn(editor, 'on');
    const tried = imports.tried;
    const paste = (text: string) =>
      editor.view.pasteText(
        text,
        Object.assign(new Event('paste'), { clipboardData: null }) as unknown as ClipboardEvent,
      );

    editor.commands.setTextSelection(5);
    // More words than an address, or a chip with it.
    paste(`${TASK} today`);
    paste(`${TASK}\ufffc`);
    // Where no chip may go: code.
    editor.commands.setTextSelection(editor.state.doc.content.size - 2);
    paste(TASK);
    // With no provider that reads an address: one without resolve.
    editor.commands.setTextSelection(5);
    host = { references: { task: { search: tasks.search, parseUrl: tasks.parseUrl } } };
    paste(TASK);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(imports.tried).toBe(tried);
    expect(on.mock.calls.filter(([event]) => event === 'transaction')).toEqual([]);
  });
});
