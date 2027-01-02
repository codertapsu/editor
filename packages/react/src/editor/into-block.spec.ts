import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type Extensions, type JSONContent } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';

import { CarouselKeys } from './carousel.js';
import { intoBlock, IntoBlockKeys } from './into-block.js';
import { LeaveBlock } from './leave-block.js';
import { withoutGapCursor } from './no-gap-cursor.js';
import { StepKeys } from './steps.js';
import { TableRepairFirst, withTableRepair } from './table-repair.js';
import { shownTab, TabKeys, TabsView } from './tabs.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const code = (value: string): JSONContent => ({ type: 'codeBlock', attrs: { language: null }, content: [text(value)] });
const image = (name: string): JSONContent => ({
  type: 'image',
  attrs: { src: `https://cdn.example.com/${name}.png`, alt: name },
});
const tab = (title: string, ...panel: JSONContent[]): JSONContent => ({
  type: 'tab',
  content: [{ type: 'tabTitle', content: [text(title)] }, ...panel],
});
const tabs = (...items: JSONContent[]): JSONContent => ({ type: 'tabs', content: items });
const step = (title: string, ...body: JSONContent[]): JSONContent => ({
  type: 'step',
  content: [{ type: 'stepTitle', content: [text(title)] }, ...body],
});
const steps = (...items: JSONContent[]): JSONContent => ({ type: 'steps', content: items });
const section = (open: boolean, title: string, ...body: JSONContent[]): JSONContent => ({
  type: 'details',
  attrs: { open },
  content: [
    { type: 'detailsSummary', content: [text(title)] },
    { type: 'detailsContent', content: body },
  ],
});
const row = (...cells: string[]): JSONContent => ({
  type: 'tableRow',
  content: cells.map((value) => ({ type: 'tableCell', content: [p(value)] })),
});
const table = (...rows: JSONContent[]): JSONContent => ({ type: 'table', content: rows });

const TABS = tabs(tab('A', p('Trong A')), tab('B', p('Trong B')));
const CODE_GROUP = tabs(tab('TS', code('let a')), tab('JS', code('var b')));
const STEPS = steps(step('Một', p('Làm một')), step('Hai', p('Làm hai')));
const OPEN = section(true, 'Tiêu đề', p('Nội dung'));
const CLOSED = section(false, 'Tiêu đề', p('Nội dung'));
const TABLE = table(row('A', 'B'), row('C', 'D'));

/** The note editor's keys and views around these blocks, with IntoBlockKeys or without it (the editor's own). */
const extensions = (into: boolean): Extensions => [
  ...createSchemaExtensions({ extend: { table: withTableRepair, step: withoutGapCursor, tab: withoutGapCursor } }),
  StepKeys,
  TabKeys,
  CarouselKeys,
  ...(into ? [IntoBlockKeys] : []),
  LeaveBlock,
  TabsView,
  TableRepairFirst,
];

describe('Backspace and Delete into a block', () => {
  let editor: Editor;
  let control: Editor | undefined;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  const build = (into: boolean, content: JSONContent[]): Editor => {
    const built = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: extensions(into),
      content: { type: 'doc', content },
    });
    built.state.doc.check();
    return built;
  };
  /** An editor as the note's. The fixtures end in a line of text, or TrailingNode would add an empty one. */
  const create = (...content: JSONContent[]) => {
    editor = build(true, content);
  };
  /** A key pressed in `target`: true when one of the editor's handlers took it. */
  const press = (key: string, init: KeyboardEventInit = {}, target = editor): boolean =>
    !target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  /** The position `offset` characters into the `nth` textblock reading `value`. */
  const at = (value: string, offset = 0, nth = 0): number => {
    let found = -1;
    let seen = 0;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === value) {
        if (seen === nth) {
          found = pos + 1 + offset;
        }
        seen += 1;
      }
      return found < 0;
    });
    return found;
  };
  /** The selection: its kind ("text" for a caret), then its textblock's type and text, and the offset in it. */
  const where = (): string => {
    const { selection } = editor.state;
    const { $from } = selection;
    const kind = (selection.toJSON() as { type: string }).type;
    return `${kind} ${$from.parent.type.name}: ${$from.parent.textContent}@${$from.parentOffset}`;
  };
  /** The top-level blocks: a line as its type and text, any other block by its type. */
  const outline = (): string[] =>
    ((editor.getJSON() as JSONContent).content ?? []).map((block) =>
      block.type === 'paragraph' || block.type === 'heading'
        ? `${block.type}: ${block.content?.[0]?.text ?? ''}`
        : String(block.type),
    );
  /** The text of each table cell, in order. */
  const cells = (): string[] => {
    const found: string[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'tableCell') {
        found.push(node.textContent);
      }
      return true;
    });
    return found;
  };
  const snapshot = (target: Editor) => ({
    doc: target.getJSON(),
    selection: target.state.selection.toJSON() as unknown,
  });
  /** What the editor's own keys make of the same press, from the same document and selection. */
  const own = (act: (target: Editor) => void) => {
    control = build(false, (editor.getJSON() as JSONContent).content ?? []);
    control.view.dispatch(
      control.state.tr.setSelection(Selection.fromJSON(control.state.doc, editor.state.selection.toJSON())),
    );
    act(control);
    return snapshot(control);
  };

  afterEach(() => {
    editor?.destroy();
    control?.destroy();
    control = undefined;
    document.body.replaceChildren();
  });

  it.each<[string, JSONContent, string]>([
    ['tabs', TABS, 'text paragraph: Trong A@7'],
    ['a code group', CODE_GROUP, 'text codeBlock: let a@5'],
    ['steps', STEPS, 'text paragraph: Làm hai@7'],
    ['an open section', OPEN, 'text paragraph: Nội dung@8'],
    ['a closed section', CLOSED, 'text detailsSummary: Tiêu đề@7'],
    ['a table', TABLE, 'text paragraph: D@1'],
  ])(
    'puts the caret at the end of the last line in view on Backspace at the start of the line after %s, and changes nothing',
    (_name, block, caret) => {
      create(p('Trước'), block, p('Sau'));
      const before = editor.getJSON();
      editor.commands.setTextSelection(at('Sau'));

      expect(press('Backspace')).toBe(true);
      expect(where()).toBe(caret);
      expect(editor.getJSON()).toEqual(before);
    },
  );

  it.each<[string, JSONContent, string]>([
    ['tabs', TABS, 'text tabTitle: A@0'],
    ['a code group', CODE_GROUP, 'text tabTitle: TS@0'],
    ['steps', STEPS, 'text stepTitle: Một@0'],
    ['an open section', OPEN, 'text detailsSummary: Tiêu đề@0'],
    ['a closed section', CLOSED, 'text detailsSummary: Tiêu đề@0'],
    ['a table', TABLE, 'text paragraph: A@0'],
  ])(
    'puts the caret at the start of the first line in view on Delete at the end of the line before %s, and changes nothing',
    (_name, block, caret) => {
      create(p('Trước'), block, p('Sau'));
      const before = editor.getJSON();
      editor.commands.setTextSelection(at('Trước', 'Trước'.length));

      expect(press('Delete')).toBe(true);
      expect(where()).toBe(caret);
      expect(editor.getJSON()).toEqual(before);
    },
  );

  it('goes into the tab shown, the one chosen last, which stays shown', () => {
    create(p('Trước'), TABS, p('Sau'));
    const shown = () => shownTab(editor.state, editor.state.doc.child(0).nodeSize, editor.state.doc.child(1));
    editor.commands.setTextSelection(at('Trong B', 2));
    editor.commands.setTextSelection(at('Sau'));
    expect(shown()).toBe(1);

    press('Backspace');
    expect(where()).toBe('text paragraph: Trong B@7');
    expect(shown()).toBe(1);

    editor.commands.setTextSelection(at('Trước', 'Trước'.length));
    press('Delete');
    expect(where()).toBe('text tabTitle: B@0');
    expect(shown()).toBe(1);
  });

  it('finds the line in view inside blocks within blocks and past pictures, and opens nothing', () => {
    create(
      p('Trước'),
      steps(step('Một', p('Làm')), step('Hai', section(false, 'Ẩn', p('Bên trong')))),
      p('Giữa'),
      tabs(tab('A', table(row('x', 'y')), image('ảnh')), tab('B', p('Trong B'))),
      p('Sau'),
    );
    const before = editor.getJSON();

    editor.commands.setTextSelection(at('Giữa'));
    press('Backspace');
    expect(where()).toBe('text detailsSummary: Ẩn@2');

    editor.commands.setTextSelection(at('Sau'));
    press('Backspace');
    expect(where()).toBe('text paragraph: y@1');

    editor.commands.setTextSelection(at('Giữa', 'Giữa'.length));
    press('Delete');
    expect(where()).toBe('text tabTitle: A@0');
    expect(editor.getJSON()).toEqual(before);
  });

  it("takes an empty line after the block on the way, as the editor's own Backspace does: one undo step", () => {
    create(p('Trước'), TABLE, p(), p('Sau'));
    editor.commands.setTextSelection(at(''));
    const expected = own((target) => press('Backspace', {}, target));

    expect(press('Backspace')).toBe(true);
    expect(where()).toBe('text paragraph: D@1');
    expect(outline()).toEqual(['paragraph: Trước', 'table', 'paragraph: Sau']);
    // Where its caret goes is its own (from prosemirror-commands 1.7.3 on, it selects the last cell whole).
    expect(snapshot(editor).doc).toEqual(expected.doc);

    editor.commands.undo();
    expect(outline()).toEqual(['paragraph: Trước', 'table', 'paragraph: ', 'paragraph: Sau']);
  });

  it("takes an empty line before the block on the way, as Tiptap's own Delete does, into the tab shown", () => {
    create(p('Trước'), p(), TABS, p('Sau'));
    editor.commands.setTextSelection(at('Trong B', 2));
    editor.commands.setTextSelection(at(''));

    expect(press('Delete')).toBe(true);
    expect(where()).toBe('text tabTitle: B@0');
    expect(outline()).toEqual(['paragraph: Trước', 'tabs', 'paragraph: Sau']);

    editor.commands.undo();
    expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'tabs', 'paragraph: Sau']);
  });

  it('adds nothing to undo and redo: the change before the press is the one taken back', () => {
    create(p('Trước'), TABLE, p('Sau'));
    editor.commands.setTextSelection(at('Sau', 3));
    editor.commands.insertContent(' nữa');
    editor.commands.setTextSelection(at('Sau nữa'));

    press('Backspace');
    expect(where()).toBe('text paragraph: D@1');

    editor.commands.undo();
    expect(outline()).toEqual(['paragraph: Trước', 'table', 'paragraph: Sau']);
    editor.commands.redo();
    expect(outline()).toEqual(['paragraph: Trước', 'table', 'paragraph: Sau nữa']);
  });

  it("leaves Backspace to Tiptap's own just after an input rule, which takes the rule back", () => {
    create(p('Trước'), TABLE, p(), p('Sau'));
    editor.commands.setTextSelection(at(''));
    editor.commands.insertContent('#');
    const { from } = editor.state.selection;
    editor.view.someProp('handleTextInput', (handle) =>
      handle(editor.view, from, from, ' ', () => editor.state.tr.insertText(' ', from)),
    );
    expect(outline()).toEqual(['paragraph: Trước', 'table', 'heading: ', 'paragraph: Sau']);

    expect(press('Backspace')).toBe(true);
    expect(outline()).toEqual(['paragraph: Trước', 'table', 'paragraph: # ', 'paragraph: Sau']);
    expect(where()).toBe('text paragraph: # @2');
  });

  it("never acts on a key a keyboard sends while it composes (isComposing): the press is the editor's own", () => {
    create(p('Trước'), TABLE, p('Sau'));
    editor.commands.setTextSelection(at('Sau'));
    expect(intoBlock(-1)(editor.state)).toBe(true);
    const expected = own((target) => press('Backspace', { isComposing: true }, target));

    press('Backspace', { isComposing: true });
    expect(snapshot(editor)).toEqual(expected);
    expect(where()).not.toBe('text paragraph: D@1');
  });

  it('never acts while ProseMirror holds a composition, even on the key events it makes itself', () => {
    create(p('Trước'), TABLE, p('Sau'));
    editor.commands.setTextSelection(at('Sau'));
    expect(intoBlock(-1)(editor.state)).toBe(true);
    // A keyboard starts a word; ProseMirror then offers its own Backspace (a
    // plain Event), as when it reads a deletion back from the page.
    const compose = (target: Editor) => {
      target.view.dom.dispatchEvent(new Event('compositionstart'));
      const backspace = Object.assign(new Event('keydown'), { key: 'Backspace', code: 'Backspace', keyCode: 8 });
      target.view.someProp('handleKeyDown', (handle) => handle(target.view, backspace as KeyboardEvent));
    };
    const expected = own(compose);

    compose(editor);
    expect(editor.view.composing).toBe(true);
    expect(snapshot(editor)).toEqual(expected);
    expect(where()).not.toBe('text paragraph: D@1');
  });

  it('acts on the key events ProseMirror makes itself once no composition is held, as its keymaps do', () => {
    create(p('Trước'), STEPS, p('Sau'));
    editor.commands.setTextSelection(at('Sau'));
    const backspace = Object.assign(new Event('keydown'), { key: 'Backspace', code: 'Backspace', keyCode: 8 });

    expect(editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, backspace as KeyboardEvent))).toBe(
      true,
    );
    expect(where()).toBe('text paragraph: Làm hai@7');
  });

  it.each(['Backspace', 'Delete'])("leaves selected cells to the table's repair and its own %s", (key) => {
    create(p('Trước'), TABLE, p('Sau'));
    const positions: number[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell') {
        positions.push(pos);
      }
      return true;
    });
    const [first = -1, second = -1] = positions;
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, first, second)));
    const expected = own((target) => press(key, {}, target));

    expect(press(key)).toBe(true);
    expect(snapshot(editor)).toEqual(expected);
    expect(cells()).toEqual(['', '', 'C', 'D']);
  });

  it("takes Shift- and Mod-Backspace and Mod-Delete as the carousel's keys do", () => {
    create(p('Trước'), STEPS, p('Sau'));
    editor.commands.setTextSelection(at('Sau'));
    expect(press('Backspace', { shiftKey: true })).toBe(true);
    expect(where()).toBe('text paragraph: Làm hai@7');

    editor.commands.setTextSelection(at('Sau'));
    expect(press('Backspace', { ctrlKey: true })).toBe(true);
    expect(where()).toBe('text paragraph: Làm hai@7');

    editor.commands.setTextSelection(at('Trước', 'Trước'.length));
    expect(press('Delete', { ctrlKey: true })).toBe(true);
    expect(where()).toBe('text stepTitle: Một@0');
  });

  it("leaves every other press to the editor's own: inside a line, over a range, from code, by other blocks", () => {
    create(p('Trước'), TABLE, p('Sau'), { type: 'blockquote', content: [p('Trích')] }, p('Dưới'));
    editor.commands.setTextSelection(at('Sau', 1));
    expect(intoBlock(-1)(editor.state)).toBe(false);
    editor.commands.setTextSelection(at('Trước', 2));
    expect(intoBlock(1)(editor.state)).toBe(false);
    editor.commands.setTextSelection({ from: at('Sau'), to: at('Sau', 2) });
    expect(intoBlock(-1)(editor.state)).toBe(false);
    editor.commands.setTextSelection(at('Dưới'));
    expect(intoBlock(-1)(editor.state)).toBe(false);
    editor.commands.setTextSelection(at('Sau', 'Sau'.length));
    expect(intoBlock(1)(editor.state)).toBe(false);
    editor.destroy();

    create(code('x = 1'), TABLE, code('y = 2'), image('ảnh'), p('Sau'));
    editor.commands.setTextSelection(at('x = 1', 'x = 1'.length));
    expect(intoBlock(1)(editor.state)).toBe(false);
    editor.commands.setTextSelection(at('y = 2'));
    expect(intoBlock(-1)(editor.state)).toBe(false);
    editor.commands.setTextSelection(at('Sau'));
    expect(intoBlock(-1)(editor.state)).toBe(false);
  });
});
