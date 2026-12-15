import { createSchemaExtensions, docMentionIds } from '@codertapsu/editor-core';
import { type CommandProps, Editor, type JSONContent } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

import { blockAt, BlockMoves, deleteBlock, duplicateBlock, moveBlock } from './blocks.js';

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const item = (text: string): JSONContent => ({ type: 'listItem', content: [p(text)] });

describe('block actions', () => {
  let editor: Editor;
  const transactions = vi.fn();

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), BlockMoves],
      content: { type: 'doc', content },
    });
    transactions.mockClear();
    editor.on('transaction', ({ transaction }) => {
      if (transaction.docChanged) {
        transactions();
      }
    });
  };
  const run = (command: (props: CommandProps) => boolean) => editor.commands.command(command);
  const texts = (json: JSONContent = editor.getJSON() as JSONContent): string[] =>
    (json.content ?? []).flatMap((block) =>
      block.type === 'paragraph'
        ? [block.content?.[0]?.text ?? '']
        : block.type === 'bulletList'
          ? [`[${(block.content ?? []).map((li) => li.content?.[0]?.content?.[0]?.text).join(', ')}]`]
          : [`<${block.type}>`],
    );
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
  /** The caret's place in its textblock. */
  const caret = () => `${editor.state.selection.$from.parent.textContent}@${editor.state.selection.$from.parentOffset}`;

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('acts on the list item the caret is in, else on its top-level block', () => {
    create(
      p('Một'),
      { type: 'bulletList', content: [item('A'), item('B')] },
      { type: 'callout', attrs: { variant: 'info' }, content: [p('Trong khung')] },
      { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } },
    );
    editor.commands.setTextSelection(at('A', 1));
    expect(blockAt(editor.state)?.node.type.name).toBe('listItem');
    editor.commands.setTextSelection(at('Trong khung', 2));
    expect(blockAt(editor.state)?.node.type.name).toBe('callout');
    let picture = -1;
    editor.state.doc.forEach((node, offset) => {
      if (node.type.name === 'image') {
        picture = offset;
      }
    });
    editor.commands.setNodeSelection(picture);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(blockAt(editor.state)?.node.type.name).toBe('image');
  });

  it('moves a block up and down in one transaction, one undo step, the caret where it was', () => {
    create(p('Một'), p('Hai'), p('Ba'));
    editor.commands.setTextSelection(at('Hai', 1));
    expect(caret()).toBe('Hai@1');

    run(({ state, dispatch }) => moveBlock(-1)(state, dispatch));
    expect(texts()).toEqual(['Hai', 'Một', 'Ba']);
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(caret()).toBe('Hai@1');
    // One undo takes back exactly the move, and redo brings it back with the caret in the block.
    editor.commands.undo();
    expect(texts()).toEqual(['Một', 'Hai', 'Ba']);
    expect(caret()).toBe('Hai@1');
    editor.commands.redo();
    expect(texts()).toEqual(['Hai', 'Một', 'Ba']);
    expect(editor.state.selection.$from.parent.textContent).toBe('Hai');
    const kept = caret();

    run(({ state, dispatch }) => moveBlock(1)(state, dispatch));
    run(({ state, dispatch }) => moveBlock(1)(state, dispatch));
    expect(texts()).toEqual(['Một', 'Ba', 'Hai']);
    expect(caret()).toBe(kept);
    // The last block goes no further down: the button's check.
    expect(moveBlock(1)(editor.state)).toBe(false);
  });

  it('moves a list item inside its list, not the list', () => {
    create(p('Trên'), { type: 'bulletList', content: [item('A'), item('B'), item('C')] }, p('Sau'));
    editor.commands.setTextSelection(at('B', 1));
    expect(caret()).toBe('B@1');

    run(({ state, dispatch }) => moveBlock(-1)(state, dispatch));
    expect(texts()).toEqual(['Trên', '[B, A, C]', 'Sau']);
    // The first item goes no further up.
    expect(moveBlock(-1)(editor.state)).toBe(false);
  });

  it('moves with Alt+Shift+arrows', () => {
    create(p('Một'), p('Hai'));
    editor.commands.setTextSelection(at('Một', 1));
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true, bubbles: true, cancelable: true }),
    );

    expect(texts()).toEqual(['Hai', 'Một']);
  });

  it('duplicates a block just after it, the caret in the copy, one undo step; a copied mention names no one new', () => {
    const mention = { type: 'mention', attrs: { id: 'u1', label: 'An', kind: 'user' } };
    create({ type: 'paragraph', content: [{ type: 'text', text: 'Hỏi ' }, mention] }, p('Sau'));
    const before = docMentionIds(editor.getJSON());
    editor.commands.setTextSelection(at('Hỏi ', 2));

    run(({ state, dispatch }) => duplicateBlock(state, dispatch));
    expect(transactions).toHaveBeenCalledTimes(1);
    expect((editor.getJSON() as JSONContent).content?.map((block) => block.content?.[0]?.text)).toEqual([
      'Hỏi ',
      'Hỏi ',
      'Sau',
    ]);
    expect(editor.state.selection.$from.index(0)).toBe(1);
    // The mentioned users are the same: a duplicate notifies no one again.
    expect(docMentionIds(editor.getJSON())).toEqual(before);

    editor.commands.undo();
    expect(editor.state.doc.childCount).toBe(2);
  });

  it('deletes a block in one undo step; the last item takes its list, the only block leaves a line', () => {
    create(p('Một'), { type: 'bulletList', content: [item('A')] }, p('Ba'));
    editor.commands.setTextSelection(at('A', 1));
    run(({ state, dispatch }) => deleteBlock(state, dispatch));
    expect(texts()).toEqual(['Một', 'Ba']);
    editor.commands.undo();
    expect(texts()).toEqual(['Một', '[A]', 'Ba']);

    editor.commands.setContent({ type: 'doc', content: [p('Chỉ một')] });
    editor.commands.setTextSelection(at('Chỉ một', 1));
    run(({ state, dispatch }) => deleteBlock(state, dispatch));
    expect(texts()).toEqual(['']);
  });
});
