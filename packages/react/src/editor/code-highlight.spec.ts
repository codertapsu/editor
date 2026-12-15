import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

import * as highlighter from '@codertapsu/editor-render/code-highlighter';

import { CodeHighlight, MAX_EDITOR_HIGHLIGHT, REDRAW_DELAY } from './code-highlight.js';

const code = (language: string | null, text: string): JSONContent => ({
  type: 'codeBlock',
  attrs: { language },
  content: [{ type: 'text', text }],
});

/** The lazy highlighter, and the redraw it brings. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Changes paused: the tokens are drawn again. */
const paused = () => new Promise((resolve) => setTimeout(resolve, REDRAW_DELAY + 50));

describe('CodeHighlight', () => {
  let editor: Editor;

  const create = (...blocks: JSONContent[]) => {
    editor = new Editor({
      element: document.createElement('div'),
      extensions: [...createSchemaExtensions(), CodeHighlight],
      content: { type: 'doc', content: blocks },
    });
  };
  const blocks = () => Array.from(editor.view.dom.querySelectorAll('pre')) as HTMLElement[];
  const tokens = (block: HTMLElement, className: string) =>
    Array.from(block.querySelectorAll(`.${className}`)).map((token) => token.textContent);
  /** The text position just inside the first code block, plus an offset. */
  const inFirstBlock = (offset: number) => 1 + offset;

  afterEach(() => editor?.destroy());

  it('highlights code in a language the editor highlights, with token classes only, dispatching nothing', async () => {
    create(code('javascript', 'const a = "x";'));
    const before = editor.getJSON();
    const transaction = vi.fn();
    editor.on('transaction', transaction);
    await settle();

    const [block] = blocks();
    expect(tokens(block, 'hljs-keyword')).toEqual(['const']);
    expect(tokens(block, 'hljs-string')).toEqual(['"x"']);
    const classes = Array.from(block.querySelectorAll('span[class]')).flatMap((span) => Array.from(span.classList));
    expect(classes.every((name) => name.startsWith('hljs-'))).toBe(true);
    expect(block.querySelector('[style]')).toBeNull();
    // An empty transaction would have added Tiptap's trailing paragraph after the code.
    expect(transaction).not.toHaveBeenCalled();
    expect(editor.getJSON()).toEqual(before);
  });

  it('leaves Plain code, and a language not listed, plain: nothing guesses', async () => {
    create(code(null, 'const a = 1;'), code('zig', 'const z = 1;'), code('jsx', 'const j = <a/>;'));
    await settle();

    for (const block of blocks()) {
      expect(block.querySelector('span[class]')).toBeNull();
    }
  });

  it('only moves the tokens while the code changes, and tokenizes just the changed block once changes pause', async () => {
    create(code('python', 'x = 1'), code('javascript', 'const a = 1;'));
    await settle();
    const tokenize = vi.spyOn(highlighter, 'highlightRanges');

    let at = inFirstBlock(0);
    for (const letter of 'def f(): ') {
      editor.commands.insertContentAt(at, letter);
      at += 1;
    }
    expect(tokenize).not.toHaveBeenCalled();
    expect(blocks()[0].textContent).toBe('def f(): x = 1');
    expect(tokens(blocks()[0], 'hljs-keyword')).toEqual([]);

    await paused();
    expect(tokens(blocks()[0], 'hljs-keyword')).toEqual(['def']);
    // The JavaScript block did not change: its tokens were kept, not made again.
    expect(tokenize).toHaveBeenCalledTimes(1);
    expect(tokenize).toHaveBeenCalledWith('python', 'def f(): x = 1');
    tokenize.mockRestore();
  });

  it('draws a block anew when its language changes', async () => {
    create(code('python', 'def f(): pass'));
    await settle();

    editor.chain().setTextSelection(inFirstBlock(0)).updateAttributes('codeBlock', { language: null }).run();
    await paused();
    expect(blocks()[0].querySelector('span[class]')).toBeNull();
  });

  it('keeps a block over the editor limit plain', async () => {
    const line = 'let a = 1;\n';
    create(code('javascript', line.repeat(Math.floor(MAX_EDITOR_HIGHLIGHT / line.length))));
    await settle();
    expect(tokens(blocks()[0], 'hljs-keyword').length).toBeGreaterThan(0);

    editor.commands.insertContentAt(inFirstBlock(0), line.repeat(2));
    await paused();
    expect(editor.state.doc.firstChild?.content.size).toBeGreaterThan(MAX_EDITOR_HIGHLIGHT);
    expect(blocks()[0].querySelector('span[class]')).toBeNull();
  });

  it("never redraws around a word being composed, a collaborator's edit included, and redraws once it ends", async () => {
    create(code('javascript', 'a'));
    await settle();

    // A keyboard starts a word: ProseMirror marks the view as composing.
    editor.view.dom.dispatchEvent(new Event('compositionstart'));
    expect(editor.view.composing).toBe(true);
    editor.view.dispatch(editor.state.tr.insertText('let ', inFirstBlock(0)));
    // A collaborator types in the same block meanwhile.
    editor.view.dispatch(editor.state.tr.insertText(' = b', inFirstBlock('let a'.length)));
    await paused();
    expect(blocks()[0].textContent).toBe('let a = b');
    expect(tokens(blocks()[0], 'hljs-keyword')).toEqual([]);

    editor.view.dom.dispatchEvent(new Event('compositionend'));
    await paused();
    expect(editor.view.composing).toBe(false);
    expect(tokens(blocks()[0], 'hljs-keyword')).toEqual(['let']);
  });

  it('loads nothing for a document without highlighted code', async () => {
    create({ type: 'paragraph', content: [{ type: 'text', text: 'const a = 1;' }] });
    await settle();

    expect(editor.view.dom.querySelector('span[class^="hljs-"]')).toBeNull();
  });
});
