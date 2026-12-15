import { createSchemaExtensions, requiredSchema } from '@codertapsu/editor-core';
import { type CommandProps, Editor, type JSONContent } from '@tiptap/core';
import type { Command } from '@tiptap/pm/state';

import { addDetailsBelow, deleteDetails, detailsAt, toggleDetails, toggleDetailsAt } from './details.js';

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const section = (title: string, body: string, open = false): JSONContent => ({
  type: 'details',
  attrs: { open },
  content: [
    { type: 'detailsSummary', content: [{ type: 'text', text: title }] },
    { type: 'detailsContent', content: [p(body)] },
  ],
});

describe('collapsible sections', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content },
    });
  };
  const run = (command: Command) =>
    editor.commands.command(({ state, dispatch }: CommandProps) => command(state, dispatch));
  /** The position `offset` characters into the textblock reading `text`. */
  const at = (text: string, offset = 0): number => {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === text) {
        found = pos + 1 + offset;
      }
      return found < 0;
    });
    return found;
  };
  const sections = () =>
    ((editor.getJSON() as JSONContent).content ?? [])
      .filter((block) => block.type === 'details')
      .map((block) => `${block.content?.[0]?.content?.[0]?.text ?? ''}${block.attrs?.['open'] ? ' (open)' : ''}`);

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('finds the section from its title or its content, and nothing outside', () => {
    create(section('Hỏi', 'Đáp'), p('Sau'));
    editor.commands.setTextSelection(at('Hỏi', 1));
    expect(detailsAt(editor.state)?.node.type.name).toBe('details');
    editor.commands.setTextSelection(at('Đáp', 1));
    expect(detailsAt(editor.state)?.node.type.name).toBe('details');
    editor.commands.setTextSelection(at('Sau', 1));
    expect(detailsAt(editor.state)).toBeNull();
  });

  it('adds an open section below, the caret in its title', () => {
    create(section('Hỏi', 'Đáp'), p('Sau'));
    editor.commands.setTextSelection(at('Hỏi', 1));
    run(addDetailsBelow);
    editor.commands.insertContent('Mới');

    expect(sections()).toEqual(['Hỏi', 'Mới (open)']);
  });

  it("opens and closes a section in its stored state, which needs schema 1; closing takes the caret to the title's end", () => {
    create(section('Hỏi', 'Đáp'), p('Sau'));
    editor.commands.setTextSelection(at('Hỏi', 1));
    run(toggleDetails);
    expect(sections()).toEqual(['Hỏi (open)']);
    expect(requiredSchema(editor.getJSON())).toBe(1);

    editor.commands.setTextSelection(at('Đáp', 2));
    run(toggleDetails);
    expect(sections()).toEqual(['Hỏi']);
    expect(editor.state.selection.$from.parent.textContent).toBe('Hỏi');
    expect(editor.state.selection.$from.parentOffset).toBe(3);
  });

  it('deletes the section, title and content, in one undo step', () => {
    create(p('Trước'), section('Hỏi', 'Đáp'), p('Sau'));
    editor.commands.setTextSelection(at('Đáp', 1));
    run(deleteDetails);
    expect(sections()).toEqual([]);
    expect((editor.getJSON() as JSONContent).content?.map((block) => block.content?.[0]?.text)).toEqual([
      'Trước',
      'Sau',
    ]);

    editor.commands.undo();
    expect(sections()).toEqual(['Hỏi']);
  });

  it('opens or closes the section at a position, the caret staying where it is outside it', () => {
    create(section('Một', 'Trong một', true), section('Hai', 'Trong hai', true), p('Sau'));
    editor.commands.setTextSelection(at('Trong một', 2));

    expect(run(toggleDetailsAt(editor.state.doc.child(0).nodeSize))).toBe(true);
    expect(sections()).toEqual(['Một (open)', 'Hai']);
    expect(editor.state.selection.from).toBe(at('Trong một', 2));
    // No section there: nothing to do.
    expect(run(toggleDetailsAt(at('Sau') - 1))).toBe(false);
  });

  it("closing takes a caret in a nested section, or a selection ending in the content, to the title's end", () => {
    const outer: JSONContent = {
      type: 'details',
      attrs: { open: true },
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'Ngoài' }] },
        { type: 'detailsContent', content: [section('Trong', 'Sâu', true)] },
      ],
    };
    create(p('Trước'), outer, p('Sau'));
    const pos = editor.state.doc.child(0).nodeSize;
    const caret = () =>
      `${editor.state.selection.$from.parent.textContent}@${editor.state.selection.$from.parentOffset}`;

    editor.commands.setTextSelection(at('Sâu', 1));
    run(toggleDetailsAt(pos));
    expect(sections()).toEqual(['Ngoài']);
    expect(caret()).toBe('Ngoài@5');

    run(toggleDetailsAt(pos));
    editor.commands.setTextSelection({ from: at('Trước', 2), to: at('Sâu', 1) });
    run(toggleDetailsAt(pos));
    expect(sections()).toEqual(['Ngoài']);
    expect(editor.state.selection.empty).toBe(true);
    expect(caret()).toBe('Ngoài@5');
  });
});
