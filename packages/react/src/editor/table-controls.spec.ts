import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import type { Transaction } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import type { ViewMutationRecord } from '@tiptap/pm/view';

import type { TableViewOptions } from '../models/table-view-options.model.js';

import { languageChanged } from './language.js';
import { isCell } from './table.js';
import {
  cellToActOn,
  closeTableSheet,
  openTableSheet,
  selectCell,
  TableControls,
  tableSheetCell,
} from './table-controls.js';
import { withTableView } from './table-view.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const td = (value: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'tableCell',
  attrs,
  content: [p(value)],
});
const th = (value: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'tableHeader',
  attrs,
  content: [p(value)],
});
const tr = (...cells: JSONContent[]): JSONContent => ({ type: 'tableRow', content: cells });
const table = (...rows: JSONContent[]): JSONContent => ({ type: 'table', content: rows });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
/** A header row (A B C) over two rows (d e f, g h i). */
const GRID = table(tr(th('A'), th('B'), th('C')), tr(td('d'), td('e'), td('f')), tr(td('g'), td('h'), td('i')));
// A line first, which takes the caret a new editor starts with.
const DOC = doc(p('Trước'), GRID, p('Sau'));
const WORDS = {
  row: 'Row',
  addRow: 'Add row',
  column: 'Column',
  addColumn: 'Add column',
  handle: 'Table',
  options: 'Table options',
};

/** Where the cell whose text is `value` starts. */
function cellAt(editor: Editor, value: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && isCell(node) && node.textContent === value) {
      found = pos;
    }
  });
  if (found < 0) {
    throw new Error(`no cell ${value}`);
  }

  return found;
}

/** Where the text of the line `value`, outside the table, starts. */
function lineAt(editor: Editor, value: string): number {
  let found = -1;
  editor.state.doc.forEach((node, offset) => {
    if (found < 0 && node.isTextblock && node.textContent === value) {
      found = offset + 1;
    }
  });

  return found;
}

const caretIn = (editor: Editor, value: string) => editor.commands.setTextSelection(cellAt(editor, value) + 2);
/** Where the first table starts, after the line before it. */
const tableStart = (editor: Editor) => editor.state.doc.child(0).nodeSize;
const control = (editor: Editor, name: 'add-column' | 'bar' | 'add-row' | 'handle') =>
  editor.view.dom.querySelector<HTMLElement>(`.zre-table__${name}`);
/** The texts of the cells marked as the sheet's (target), or as in its row or its column, in document order. */
const marked = (editor: Editor, name: 'target' | 'row' | 'column') =>
  Array.from(editor.view.dom.querySelectorAll(`.zre-cell--${name}`), (cell) => cell.textContent);
/** What a screen reader names a button: its label, else its words outside what is hidden from it. */
const named = (button: Element | null) =>
  button?.getAttribute('aria-label') ??
  Array.from(button?.childNodes ?? [])
    .filter((child) => !(child instanceof Element && child.getAttribute('aria-hidden') === 'true'))
    .map((child) => child.textContent)
    .join('');
const transactions = (editor: Editor): Transaction[] => {
  const seen: Transaction[] = [];
  editor.on('transaction', ({ transaction }) => seen.push(transaction));

  return seen;
};

describe("a table's controls on touch, and the cell its sheet acts on", () => {
  let editors: Editor[] = [];
  let calls: string[] = [];

  beforeAll(() => {
    // ProseMirror measures layout that jsdom does not compute.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editors.forEach((editor) => {
      editor.view.dom.parentElement?.remove();
      editor.destroy();
    });
    editors = [];
    calls = [];
  });

  /** Options whose actions say what they were asked. */
  const options = (overrides: Partial<TableViewOptions> = {}): TableViewOptions => ({
    words: () => WORDS,
    actions: () => ({
      addRow: (tablePos) => calls.push(`addRow ${tablePos}`),
      addColumn: (tablePos) => calls.push(`addColumn ${tablePos}`),
      options: (tablePos, handle) => calls.push(`options ${tablePos} ${handle.className}`),
    }),
    offer: () => true,
    ...overrides,
  });

  function create(content: JSONContent = DOC, tableOptions: TableViewOptions | null = options()): Editor {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({ extend: { table: (node) => withTableView(node, tableOptions) } }),
        TableControls,
      ],
      content,
    });
    editors.push(editor);

    return editor;
  }

  const open = (editor: Editor, value: string) =>
    editor.view.dispatch(openTableSheet(editor.state.tr, cellAt(editor, value)));

  it('draws its controls only while the selection is in the table, as islands after its rows, and writes nothing', () => {
    const editor = create();
    const before = editor.state.doc;
    expect(control(editor, 'bar')).toBeNull();

    caretIn(editor, 'e');
    const wrapper = editor.view.dom.querySelector('.zre-table');
    expect(wrapper?.classList.contains('zre-table--active')).toBe(true);
    // The scroller, alone across the width, then the bar under it, after the rows, never before them.
    expect(Array.from(wrapper?.children ?? [], (child) => child.className)).toEqual(['tableWrapper', 'zre-table__bar']);
    expect(Array.from(control(editor, 'bar')?.children ?? [], (child) => child.className)).toEqual([
      'zre-table__add-row',
      'zre-table__add-column',
      'zre-table__handle',
    ]);
    expect(control(editor, 'bar')?.getAttribute('contenteditable')).toBe('false');
    // Each says its word, and is named in words that hold it.
    expect(named(control(editor, 'add-row'))).toBe('Add row');
    expect(control(editor, 'add-row')?.textContent).toContain('Row');
    expect(named(control(editor, 'add-column'))).toBe('Add column');
    expect(control(editor, 'add-column')?.textContent).toContain('Column');
    expect(named(control(editor, 'handle'))).toBe('Table options');
    expect(control(editor, 'handle')?.textContent).toContain('Table');
    expect(control(editor, 'handle')?.getAttribute('aria-haspopup')).toBe('dialog');

    // A range of cells holds the selection too.
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellAt(editor, 'd'), cellAt(editor, 'e'))),
    );
    expect(control(editor, 'bar')).not.toBeNull();

    editor.commands.setTextSelection(lineAt(editor, 'Sau'));
    expect(control(editor, 'bar')).toBeNull();
    expect(wrapper?.classList.contains('zre-table--active')).toBe(false);
    expect(editor.state.doc).toBe(before);
  });

  it('draws them for the table holding the selection only, of two', () => {
    const editor = create(doc(p('Trước'), GRID, p('Giữa'), table(tr(td('x'), td('y'))), p('Sau')));

    caretIn(editor, 'y');
    const active = editor.view.dom.querySelectorAll('.zre-table--active');
    expect(active).toHaveLength(1);
    expect(Array.from(active[0]?.querySelectorAll('td, th') ?? [], (cell) => cell.textContent)).toEqual(['x', 'y']);
    expect(editor.view.dom.querySelectorAll('.zre-table__bar')).toHaveLength(1);
  });

  it('acts on the table where it is at the tap, each control its own way, and brings a new column into view', () => {
    const editor = create();
    caretIn(editor, 'e');
    // The line above grows: the table moves, the caret stays in it.
    editor.view.dispatch(editor.state.tr.insertText(' nữa', lineAt(editor, 'Trước') + 'Trước'.length));
    const scroller = editor.view.dom.querySelector<HTMLElement>('.tableWrapper');
    if (!scroller) {
      throw new Error('no scroller');
    }
    let scrollLeft = 0;
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, get: () => 640 });
    Object.defineProperty(scroller, 'scrollLeft', {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value;
      },
    });

    control(editor, 'add-row')?.click();
    expect(scrollLeft).toBe(0);
    control(editor, 'add-column')?.click();
    expect(scrollLeft).toBe(640);
    control(editor, 'handle')?.click();

    const at = tableStart(editor);
    expect(at).toBe(lineAt(editor, 'Trước nữa') + 'Trước nữa'.length + 1);
    expect(calls).toEqual([`addRow ${at}`, `addColumn ${at}`, `options ${at} zre-table__handle`]);
  });

  it('keeps the focus where it is on a press, and keeps its events and changes, a selection in it too, from the editor', () => {
    const editor = create();
    caretIn(editor, 'e');
    const before = editor.state.selection.from;

    for (const name of ['add-column', 'add-row', 'handle'] as const) {
      for (const type of ['pointerdown', 'mousedown']) {
        const press = new Event(type, { bubbles: true, cancelable: true });
        control(editor, name)?.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
      }
    }
    expect(editor.state.selection.from).toBe(before);

    // ProseMirror asks the view through its description of the view's element.
    const view = (
      editor.view.dom.querySelector('.zre-table') as unknown as {
        pmViewDesc: { stopEvent(event: Event): boolean; ignoreMutation(mutation: ViewMutationRecord): boolean };
      }
    ).pmViewDesc;
    const eventOn = (target: EventTarget | null) =>
      Object.defineProperty(new Event('mousedown'), 'target', { value: target });
    const handle = control(editor, 'handle');
    const line = editor.view.dom.querySelector('td p');
    if (!handle || !line) {
      throw new Error('no handle or cell');
    }
    expect(view.stopEvent(eventOn(handle))).toBe(true);
    expect(view.stopEvent(eventOn(line))).toBe(false);
    expect(view.ignoreMutation({ type: 'selection', target: handle })).toBe(true);
    expect(view.ignoreMutation({ type: 'selection', target: line })).toBe(false);
  });

  it('acts on nothing in an editor that cannot be edited now, or where tables may not change now, and has none without options', () => {
    const editor = create();
    caretIn(editor, 'e');
    editor.setEditable(false);
    control(editor, 'add-row')?.click();
    control(editor, 'add-column')?.click();
    control(editor, 'handle')?.click();
    expect(calls).toEqual([]);

    const fixed = create(DOC, options({ offer: () => false }));
    caretIn(fixed, 'e');
    expect(control(fixed, 'bar')?.hidden).toBe(true);
    control(fixed, 'add-row')?.click();
    expect(calls).toEqual([]);

    // A comment's or a description's editor: its tables have no controls.
    const plain = create(DOC, null);
    caretIn(plain, 'e');
    expect(plain.view.dom.querySelector('.zre-table--active')).toBeNull();
    expect(control(plain, 'bar')).toBeNull();
  });

  it('only draws itself again on a change, dispatching nothing of its own; drawn anew, it keeps its controls', () => {
    const editor = create();
    caretIn(editor, 'e');
    const wrapper = editor.view.dom.querySelector('.zre-table');
    const seen = transactions(editor);

    editor.view.dispatch(editor.state.tr.insertText('x'));
    expect(editor.view.dom.querySelector('.zre-table')).toBe(wrapper);
    expect(control(editor, 'bar')).not.toBeNull();

    // The table's own attributes: Tiptap draws a new view, which starts with the controls on.
    const at = tableStart(editor);
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, { ...editor.state.doc.child(1).attrs, borderless: true }),
    );
    expect(editor.view.dom.querySelectorAll('.zre-table--active')).toHaveLength(1);
    expect(control(editor, 'bar')).not.toBeNull();
    expect(seen).toHaveLength(2);
  });

  it("says its words in the editor's language, at once on a change", () => {
    let words = WORDS;
    const editor = create(DOC, options({ words: () => words }));
    caretIn(editor, 'e');

    words = {
      row: 'Hàng',
      addRow: 'Thêm hàng',
      column: 'Cột',
      addColumn: 'Thêm cột',
      handle: 'Bảng',
      options: 'Tuỳ chọn bảng',
    };
    languageChanged(editor.view);
    expect(named(control(editor, 'add-row'))).toBe('Thêm hàng');
    expect(control(editor, 'add-row')?.textContent).toContain('Hàng');
    expect(named(control(editor, 'add-column'))).toBe('Thêm cột');
    expect(control(editor, 'add-column')?.textContent).toContain('Cột');
    expect(named(control(editor, 'handle'))).toBe('Tuỳ chọn bảng');
    expect(control(editor, 'handle')?.textContent).toContain('Bảng');
  });

  it("marks the sheet's cell, its row and its column while it is open, a cell spanning into them too; nothing once closed", () => {
    const editor = create(
      doc(
        p('Trước'),
        table(tr(th('A', { colspan: 2 }), th('C')), tr(td('d'), td('e'), td('f')), tr(td('g'), td('h'), td('i'))),
        p('Sau'),
      ),
    );
    editor.commands.setTextSelection(lineAt(editor, 'Sau'));
    const seen = transactions(editor);

    open(editor, 'e');
    expect(tableSheetCell(editor.state)).toBe(cellAt(editor, 'e'));
    expect(marked(editor, 'target')).toEqual(['e']);
    expect(marked(editor, 'row')).toEqual(['d', 'e', 'f']);
    expect(marked(editor, 'column')).toEqual(['A', 'e', 'h']);
    // Opening it writes nothing, and leaves nothing to undo.
    expect(seen.map((each) => [each.docChanged, each.getMeta('addToHistory')])).toEqual([[false, false]]);

    editor.view.dispatch(closeTableSheet(editor.state.tr));
    expect(tableSheetCell(editor.state)).toBeUndefined();
    expect(editor.view.dom.querySelector('[class*="zre-cell--"]')).toBeNull();
  });

  it("follows the sheet's cell through changes here, and lets it go once it is deleted, for good", () => {
    const editor = create();
    open(editor, 'e');

    // The line above grows, a row is added above it, the column after it deleted.
    editor.view.dispatch(editor.state.tr.insertText(' nữa', lineAt(editor, 'Trước') + 'Trước'.length));
    expect(tableSheetCell(editor.state)).toBe(cellAt(editor, 'e'));
    caretIn(editor, 'A');
    editor.chain().addRowAfter().run();
    expect(tableSheetCell(editor.state)).toBe(cellAt(editor, 'e'));
    caretIn(editor, 'f');
    editor.chain().deleteColumn().run();
    expect(tableSheetCell(editor.state)).toBe(cellAt(editor, 'e'));

    // Text typed in it, its own attributes set: still the cell.
    editor.view.dispatch(editor.state.tr.insertText('x', cellAt(editor, 'e') + 2));
    expect(tableSheetCell(editor.state)).toBe(cellAt(editor, 'xe'));
    caretIn(editor, 'xe');
    editor.chain().setCellAttribute('align', 'center').run();
    expect(tableSheetCell(editor.state)).toBe(cellAt(editor, 'xe'));
    expect(marked(editor, 'target')).toEqual(['xe']);

    // Its row deleted: gone, nothing marked, though the sheet is open; an undo brings the row back, not the cell.
    editor.chain().deleteRow().run();
    expect(tableSheetCell(editor.state)).toBeNull();
    expect(marked(editor, 'target')).toEqual([]);
    editor.commands.undo();
    expect(cellAt(editor, 'xe')).toBeGreaterThan(0);
    expect(tableSheetCell(editor.state)).toBeNull();

    // The table deleted.
    open(editor, 'h');
    caretIn(editor, 'h');
    editor.chain().deleteTable().run();
    expect(tableSheetCell(editor.state)).toBeNull();
  });

  it('acts on the selection’s cell in its table, else the first, by moving the caret there only', () => {
    const editor = create(doc(p('Trước'), GRID, p('Giữa'), table(tr(td('x'), td('y'))), p('Sau')));
    const first = tableStart(editor);
    const second = first + editor.state.doc.child(1).nodeSize + editor.state.doc.child(2).nodeSize;

    editor.commands.setTextSelection(lineAt(editor, 'Sau'));
    expect(cellToActOn(editor.state, first)).toBe(cellAt(editor, 'A'));
    caretIn(editor, 'y');
    expect(cellToActOn(editor.state, first)).toBe(cellAt(editor, 'A'));
    expect(cellToActOn(editor.state, second)).toBe(cellAt(editor, 'y'));
    expect(cellToActOn(editor.state, 0)).toBeNull();
    // A range: its head's cell.
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellAt(editor, 'd'), cellAt(editor, 'f'))),
    );
    expect(cellToActOn(editor.state, first)).toBe(cellAt(editor, 'f'));
    expect(selectCell(editor.state, cellAt(editor, 'f'))).toBeNull();

    const move = selectCell(editor.state, cellAt(editor, 'h'));
    expect(move?.docChanged).toBe(false);
    if (move) {
      editor.view.dispatch(move);
    }
    expect(editor.state.selection.from).toBe(cellAt(editor, 'h') + 2);
    expect(cellToActOn(editor.state, first)).toBe(cellAt(editor, 'h'));
  });

  describe('in a live note', () => {
    /** Two people on one note: two Y.Docs joined as the server joins its clients, each with an editor. */
    function twoPeople(content: JSONContent = DOC): { a: Editor; b: Editor } {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const relay = {};
      for (const [from, to] of [
        [docA, docB],
        [docB, docA],
      ] as const) {
        from.on('update', (update: Uint8Array, origin: unknown) => {
          if (origin !== relay) {
            Y.applyUpdate(to, update, relay);
          }
        });
      }
      seedYDoc(docA, content);
      const editorOn = (ydoc: Y.Doc) => {
        const editor = new Editor({
          element: document.body.appendChild(document.createElement('div')),
          // As a live note's editors are built: Yjs owns undo.
          extensions: [
            ...createSchemaExtensions({
              undoRedo: false,
              extend: { table: (node) => withTableView(node, options()) },
            }),
            TableControls,
            Collaboration.configure({ document: ydoc, field: 'zdoc' }),
          ],
        });
        editors.push(editor);

        return editor;
      };

      return { a: editorOn(docA), b: editorOn(docB) };
    }

    it("follows the sheet's cell through a collaborator's changes: another cell's text, a row above, its own text", () => {
      const { a, b } = twoPeople();
      open(a, 'e');
      expect(tableSheetCell(a.state)).toBe(cellAt(a, 'e'));

      b.view.dispatch(b.state.tr.insertText('!', cellAt(b, 'A') + 3));
      expect(cellAt(a, 'A!')).toBeGreaterThan(0);
      expect(tableSheetCell(a.state)).toBe(cellAt(a, 'e'));
      expect(marked(a, 'target')).toEqual(['e']);

      caretIn(b, 'A!');
      b.chain().addRowAfter().run();
      expect(a.state.doc.child(1).childCount).toBe(4);
      expect(tableSheetCell(a.state)).toBe(cellAt(a, 'e'));

      b.view.dispatch(b.state.tr.insertText('y', cellAt(b, 'e') + 2));
      expect(tableSheetCell(a.state)).toBe(cellAt(a, 'ye'));

      b.view.dispatch(b.state.tr.insertText(' nữa', lineAt(b, 'Trước') + 'Trước'.length));
      expect(tableSheetCell(a.state)).toBe(cellAt(a, 'ye'));
      expect(marked(a, 'row')).toEqual(['d', 'ye', 'f']);
    });

    it("lets the sheet's cell go once a collaborator deletes its row, or the table", () => {
      const { a, b } = twoPeople();
      open(a, 'e');

      caretIn(b, 'e');
      b.chain().deleteRow().run();
      expect(() => cellAt(a, 'e')).toThrow();
      expect(tableSheetCell(a.state)).toBeNull();
      expect(marked(a, 'target')).toEqual([]);

      open(a, 'h');
      const at = tableStart(b);
      b.commands.deleteRange({ from: at, to: at + b.state.doc.child(1).nodeSize });
      expect(a.state.doc.childCount).toBe(2);
      expect(tableSheetCell(a.state)).toBeNull();
    });

    it("follows it through one's own changes there too, and lets it go once deleted", () => {
      const { a } = twoPeople();
      open(a, 'e');

      caretIn(a, 'A');
      a.chain().addRowAfter().run();
      expect(tableSheetCell(a.state)).toBe(cellAt(a, 'e'));
      a.view.dispatch(a.state.tr.insertText('x', cellAt(a, 'e') + 2));
      expect(tableSheetCell(a.state)).toBe(cellAt(a, 'xe'));

      caretIn(a, 'xe');
      a.chain().deleteRow().run();
      expect(tableSheetCell(a.state)).toBeNull();
    });
  });
});
