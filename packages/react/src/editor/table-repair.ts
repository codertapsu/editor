import {
  type AnyExtension,
  type ChainedCommands,
  type CommandProps,
  type Editor,
  Extension,
  type Node,
} from '@tiptap/core';
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Selection } from '@tiptap/pm/state';
import { CellSelection, fixTables, fixTablesKey, TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';

/**
 * Tables are repaired by whoever acts on them, before acting.
 *
 * A table stops being rectangular when two people change its structure at
 * once on a live note: a column added here, a row there, one of them offline.
 * After they sync, the new row is a cell short. On a live note the repair
 * that follows the sync is dropped (TableRepairAfterSync), so the table stays
 * as the sync left it, the same for everyone, until someone acts on it:
 *
 * - an edit in the table repairs it on the way, as prosemirror-tables always
 *   does after a local edit;
 * - a structural action repairs it first: the dock's table commands
 *   (runOnTable), and the keys, mouse and paste that prosemirror-tables and
 *   Tiptap's table keymap act on (TableRepairFirst). The repair is its own
 *   transaction, dispatched just before: prosemirror-tables' commands map
 *   positions through their transaction as though it were fresh, so a repair
 *   in the same one would shift where they cut;
 * - Tiptap's commands that read the table's layout refuse an uneven table
 *   (withTableRepair), so no other way in can work from one either.
 *   prosemirror-tables maps a missing cell onto the table's first cell: a
 *   column deleted from an uneven table would take that cell with it.
 *
 * Two people acting on the same uneven table within one round trip both
 * repair it, and it gains an empty column; nothing is lost.
 */

/**
 * Tiptap's table commands that read the table's layout, through its map.
 * Not deleteTable, insertTable or fixTables, which read none.
 */
const READS_LAYOUT: ReadonlySet<string> = new Set([
  'addColumnBefore',
  'addColumnAfter',
  'deleteColumn',
  'addRowBefore',
  'addRowAfter',
  'deleteRow',
  'mergeCells',
  'splitCell',
  'toggleHeaderColumn',
  'toggleHeaderRow',
  'toggleHeaderCell',
  'mergeOrSplit',
  'setCellAttribute',
  'goToNextCell',
  'goToPreviousCell',
  'setCellSelection',
]);

/** Keys that move across cells by the table's map (prosemirror-tables' arrows, Tiptap's Tab). */
const MOVE_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab']);

/**
 * Keys that read the map only to clear a selection of cells
 * (deleteCellSelection, deleteTableWhenAllCellsSelected). In a cell's text
 * they delete text, and joining stops at the cell's edge.
 */
const DELETE_KEYS: ReadonlySet<string> = new Set(['Backspace', 'Delete']);

type TableCommand = (...args: unknown[]) => (props: CommandProps) => boolean;

/**
 * Where a guarded command reads the layout: the selection's table, or for
 * setCellSelection the table its anchor cell is in (the caret may be outside
 * it).
 */
function layoutAt(name: string, args: unknown[], props: CommandProps): ResolvedPos | null {
  if (name !== 'setCellSelection') {
    return props.state.selection.$head;
  }
  const anchor = (args[0] as { anchorCell?: unknown } | undefined)?.anchorCell;

  return typeof anchor === 'number' && anchor >= 0 && anchor <= props.state.doc.content.size
    ? props.state.doc.resolve(anchor)
    : null;
}

/** The table `$pos` is in, if any. */
function tableAt($pos: ResolvedPos): ProseMirrorNode | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    if (node.type.spec['tableRole'] === 'table') {
      return node;
    }
  }

  return null;
}

/**
 * True when the table is not rectangular: a row short of cells, or cells that
 * overlap. Columns of different widths (a colwidth mismatch, which
 * prosemirror-tables also evens out) move no cell in its map, so they do not
 * count.
 */
export function isUnevenTable(table: ProseMirrorNode): boolean {
  return TableMap.get(table).problems?.some((problem) => problem.type !== 'colwidth mismatch') ?? false;
}

/** True when the table `$pos` is in is not rectangular. */
function isUneven($pos: ResolvedPos | null): boolean {
  const table = $pos && tableAt($pos);

  return Boolean(table && isUnevenTable(table));
}

/** The cell end of a selection: its head, for a range of cells too. */
const headOf = (selection: Selection): ResolvedPos => selection.$head;

/**
 * Repairs every table prosemirror-tables finds a problem in, as its own local
 * transaction (without its fixTablesKey, so TableRepairAfterSync keeps it).
 * False when there was nothing to repair, and in a view that may not edit:
 * its Y.Doc would hold a repair the server never took, and its next edit,
 * once it may edit, would build on it and be refused.
 */
export function repairTables(view: EditorView): boolean {
  if (!view.editable) {
    return false;
  }
  const tr = fixTables(view.state);
  if (!tr) {
    return false;
  }
  view.dispatch(tr.setMeta(fixTablesKey, undefined));

  return true;
}

/**
 * Runs a dock command on the table under the caret, repaired first if it is
 * uneven. Only then: a repair nobody acted on would go out for nothing, and
 * add to the odds of two people repairing at once. The editor takes focus,
 * as the dock wants; `focus: false` leaves it as it is, for the table's own
 * controls and its sheet, which never bring the keyboard up.
 */
export function runOnTable(
  editor: Editor,
  command: (chain: ChainedCommands) => ChainedCommands,
  focus = true,
): boolean {
  if (isUneven(headOf(editor.state.selection))) {
    repairTables(editor.view);
  }
  const chain = editor.chain();

  return command(focus ? chain.focus() : chain).run();
}

/** Repairs the tables when the one at `$pos` is uneven, before a handler acts on it. */
function repairBefore(view: EditorView, $pos: ResolvedPos | null): false {
  if (isUneven($pos)) {
    repairTables(view);
  }

  return false;
}

/**
 * Repairs an uneven table before the keys, mouse and paste that act on its
 * cells reach prosemirror-tables or Tiptap's table keymap. Typing needs
 * nothing, as the edit repairs it on the way, and nothing is dispatched while
 * a keyboard composes.
 *
 * Never under one of ProseMirror's own key events (a plain Event, not a
 * KeyboardEvent): after a composition it reads back a deletion the keyboard
 * made, works the edit out, then offers a synthetic Backspace. A repair in
 * between would move the positions that edit was worked out at (in an
 * iPhone's WebKit, "hello" losing its "h" instead of its "o").
 */
export const TableRepairFirst = Extension.create({
  name: 'zraTableRepairFirst',
  // First among the editor's handlers: above Collaboration, Link and
  // Paragraph (1000), which would otherwise tie and go by registration order.
  priority: 1100,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('zraTableRepairFirst'),
        props: {
          handleKeyDown: (view, event) => {
            if (!(event instanceof KeyboardEvent) || event.isComposing || view.composing) {
              return false;
            }
            const { selection } = view.state;
            const readsLayout =
              MOVE_KEYS.has(event.key) || (DELETE_KEYS.has(event.key) && selection instanceof CellSelection);

            return readsLayout ? repairBefore(view, headOf(selection)) : false;
          },
          handlePaste: (view) => repairBefore(view, headOf(view.state.selection)),
          handleDOMEvents: {
            mousedown: (view, event) => {
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY });

              return repairBefore(view, at ? view.state.doc.resolve(at.pos) : null);
            },
          },
        },
      }),
    ];
  },
});

/**
 * Wraps editor-core's table extension (createSchemaExtensions' `extend`):
 * the table commands that read the layout refuse a table that is not
 * rectangular. runOnTable and TableRepairFirst repair it first; nothing
 * else may act on it uneven. The schema is unchanged.
 */
export function withTableRepair(table: AnyExtension): AnyExtension {
  return (table as Node).extend({
    addCommands() {
      const commands = (this.parent?.() ?? {}) as Record<string, TableCommand>;

      const guarded = Object.fromEntries(
        Object.entries(commands).map(([name, command]) => [
          name,
          READS_LAYOUT.has(name)
            ? (...args: unknown[]) =>
                (props: CommandProps) =>
                  !isUneven(layoutAt(name, args, props)) && command(...args)(props)
            : command,
        ]),
      );

      return {
        ...guarded,
        // A repair made on purpose: without fixTablesKey, which TableRepairAfterSync
        // drops after a sync. Give it a transaction of its own (repairTables): in the
        // same one as a layout command, prosemirror-tables would cut in the wrong place.
        fixTables:
          () =>
          ({ state, dispatch }: CommandProps) => {
            if (dispatch) {
              fixTables(state)?.setMeta(fixTablesKey, undefined);
            }

            return true;
          },
      };
    },
  });
}
