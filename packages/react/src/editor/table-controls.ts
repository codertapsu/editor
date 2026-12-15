import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey, type Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { cellAround, CellSelection, TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { isCell } from './table.js';
import { isUnevenTable } from './table-repair.js';
import { type SyncState, syncState } from './y-keys.js';

/** A node's element in the shared document of a live note: y-tiptap's binding maps each to the node drawn from it. */
type SharedNode = SyncState['binding']['mapping'] extends Map<infer K, unknown> ? K : never;

/** The cell a table's sheet acts on. */
interface SheetCell {
  /** Where it starts now; null once it is gone. */
  pos: number | null;
  /** On a live note, its shared element, which says where it is after a collaborator's change. */
  shared: SharedNode | null;
}

type SheetMeta = { open: number } | { close: true };

/** Set on a table holding the selection: its view draws its controls then. */
export const ACTIVE_TABLE = 'zreActiveTable';

const key = new PluginKey<SheetCell | null>('zreTableControls');

/** Where the cell the selection is in starts: its head's, for a range of cells. */
function headCell(selection: Selection): ResolvedPos | null {
  return selection instanceof CellSelection ? selection.$headCell : cellAround(selection.$head);
}

/** The table the selection is in, and where it starts; null outside a table. */
function tableAt(selection: Selection): { node: ProseMirrorNode; pos: number } | null {
  const $cell = headCell(selection);
  if (!$cell || $cell.depth < 1) {
    return null;
  }

  return { node: $cell.node(-1), pos: $cell.before(-1) };
}

/**
 * The cell a table's controls act on: the one the selection is in, if it
 * is in the table at `tablePos`, else that table's first. Null when no
 * table starts there.
 */
export function cellToActOn(state: EditorState, tablePos: number): number | null {
  if (state.doc.nodeAt(tablePos)?.type.spec['tableRole'] !== 'table') {
    return null;
  }
  const $cell = headCell(state.selection);

  return $cell && $cell.depth > 0 && $cell.before(-1) === tablePos ? $cell.pos : tablePos + 2;
}

/**
 * The caret into the cell at `cellPos`, where the table's commands act; null
 * when the selection is in it already. A selection only: no undo step, and
 * no keyboard, as an editor without focus keeps its DOM selection as it is.
 */
export function selectCell(state: EditorState, cellPos: number): Transaction | null {
  if (headCell(state.selection)?.pos === cellPos) {
    return null;
  }

  return state.tr.setSelection(TextSelection.near(state.doc.resolve(cellPos + 1)));
}

/** The shared element the cell at `pos` was drawn from, on a live note; null elsewhere. */
function sharedCell(state: EditorState, pos: number): SharedNode | null {
  const cell = state.doc.nodeAt(pos);
  const mapping = syncState(state)?.binding.mapping;
  if (!cell || !mapping) {
    return null;
  }
  for (const [shared, node] of mapping) {
    if (node === cell) {
      return shared;
    }
  }

  return null;
}

/** Where the node drawn from `shared` is in the document now, if it is there. */
function findShared(state: EditorState, shared: SharedNode): number | null {
  const node = syncState(state)?.binding.mapping.get(shared);
  let found: number | null = null;
  if (node && !Array.isArray(node)) {
    state.doc.descendants((child, pos) => {
      if (found === null && child === node) {
        found = pos;
      }

      return found === null;
    });
  }

  return found;
}

/**
 * Where the sheet's cell starts after `tr`, or null once it is gone. Its
 * content's start, mapped through the transaction, is still the start of a
 * cell after an edit in the table, a row or column added or deleted
 * elsewhere, or its own attributes set; a cell deleted maps between cells,
 * or out of the table. y-tiptap writes a collaborator's change to a table
 * by replacing it whole, so nothing in it maps through that: then the
 * cell's shared element says where it is, and that it is gone once it is
 * deleted. For a local change, the binding reads the document as it was
 * (it follows after the view updates): the cell drawn then is in the new
 * document only if the change moved it whole.
 */
function follow(cell: SheetCell, tr: Transaction, state: EditorState): number | null {
  if (cell.pos === null) {
    return null;
  }
  const inside = tr.mapping.map(cell.pos + 1, -1);
  const $inside = state.doc.resolve(inside);
  if (isCell($inside.parent) && $inside.parentOffset === 0) {
    return inside - 1;
  }

  return cell.shared ? findShared(state, cell.shared) : null;
}

/** The sheet's cell, its row and its column, marked: a band each, across every cell that covers them. */
function highlight(state: EditorState, cellPos: number): Decoration[] {
  const $cell = state.doc.resolve(cellPos);
  const table = $cell.node(-1);
  const tableStart = $cell.start(-1);
  const relative = cellPos - tableStart;
  const marked = new Map<number, string[]>([[relative, ['zre-cell--target']]]);
  // An uneven table's map points missing cells at its first: the cell alone then.
  if (!isUnevenTable(table)) {
    const map = TableMap.get(table);
    const rect = map.findCell(relative);
    // Every cell over the rows and columns given, one spanning into them from before too.
    const mark = (name: string, top: number, bottom: number, left: number, right: number) => {
      for (let row = top; row < bottom; row++) {
        for (let column = left; column < right; column++) {
          const pos = map.map[row * map.width + column];
          const names = pos === undefined ? [] : (marked.get(pos) ?? []);
          if (pos !== undefined && !names.includes(name)) {
            marked.set(pos, [...names, name]);
          }
        }
      }
    };
    mark('zre-cell--row', rect.top, rect.bottom, 0, map.width);
    mark('zre-cell--column', 0, map.height, rect.left, rect.right);
  }

  return Array.from(marked, ([pos, names]) => {
    const node = table.nodeAt(pos);
    const from = tableStart + pos;

    return Decoration.node(from, from + (node?.nodeSize ?? 0), { class: names.join(' ') });
  }).filter((decoration) => decoration.to > decoration.from);
}

/** Opens the table's sheet on the cell at `cellPos`: its row and column marked while it is open. */
export function openTableSheet(tr: Transaction, cellPos: number): Transaction {
  return tr.setMeta(key, { open: cellPos } satisfies SheetMeta).setMeta('addToHistory', false);
}

/** Closes the table's sheet: nothing marked. */
export function closeTableSheet(tr: Transaction): Transaction {
  return tr.setMeta(key, { close: true } satisfies SheetMeta).setMeta('addToHistory', false);
}

/**
 * The table sheet's cell: where it starts now, null once it is gone
 * (deleted, here or by a collaborator); undefined while no sheet is open.
 */
export function tableSheetCell(state: EditorState): number | null | undefined {
  const cell = key.getState(state);

  return cell ? cell.pos : undefined;
}

/**
 * A table's controls on touch: the table holding the selection is marked
 * (ACTIVE_TABLE), so its view (table-view.ts) draws "＋ Thêm hàng", the "＋"
 * for a column and the "Bảng ▾" handle; and while its sheet is open, the
 * sheet's cell and its row and column are marked, that cell followed
 * through every change, a collaborator's too, until it is gone. Decorations
 * only: nothing written, nothing a collaborator sees.
 */
export const TableControls = Extension.create({
  name: 'zreTableControls',

  addProseMirrorPlugins() {
    return [
      new Plugin<SheetCell | null>({
        key,
        state: {
          init: () => null,
          apply: (tr, cell, _before, state) => {
            const meta = tr.getMeta(key) as SheetMeta | undefined;
            if (meta) {
              return 'open' in meta ? { pos: meta.open, shared: sharedCell(state, meta.open) } : null;
            }
            if (!cell || !tr.docChanged) {
              return cell;
            }
            const pos = follow(cell, tr, state);

            return pos === cell.pos ? cell : { ...cell, pos };
          },
        },
        props: {
          decorations: (state) => {
            const decorations: Decoration[] = [];
            const table = tableAt(state.selection);
            if (table) {
              decorations.push(
                Decoration.node(table.pos, table.pos + table.node.nodeSize, {}, { [ACTIVE_TABLE]: true }),
              );
            }
            const cell = key.getState(state);
            if (cell?.pos != null && isCell(state.doc.nodeAt(cell.pos))) {
              decorations.push(...highlight(state, cell.pos));
            }

            return decorations.length ? DecorationSet.create(state.doc, decorations) : DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
