import type { AnyExtension, Node } from '@tiptap/core';
import { TableView } from '@tiptap/extension-table';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Decoration, EditorView, ViewMutationRecord } from '@tiptap/pm/view';

import type { TableViewOptions } from '../models/table-view-options.model.js';

import { icon, islandButton, setAttr, setHidden, setText } from './islands.js';
import { onLanguageChange } from './language.js';
import { ACTIVE_TABLE } from './table-controls.js';

type TableAction = keyof ReturnType<TableViewOptions['actions']>;

/**
 * The narrowest a column gets, in CSS pixels: below it a cell is too narrow
 * to type in. An automatic column gets at least this once others have widths.
 */
export const CELL_MIN_WIDTH = 96;

/** True when a column of the table has a width (read from the first row, as Tiptap draws them). */
export function hasColumnWidths(table: ProseMirrorNode): boolean {
  let found = false;
  table.firstChild?.forEach((cell) => {
    const widths: unknown = cell.attrs['colwidth'];
    found ||= Array.isArray(widths) && widths.some((width) => typeof width === 'number' && width > 0);
  });

  return found;
}

/**
 * Tiptap's TableView, which puts the table in a wrapper that scrolls sideways
 * and redraws the <colgroup> whenever the table changes (drawn from the
 * node's spec instead, the columns kept the widths the table was first drawn
 * with). It also marks a table once a column has a width: the layout is then
 * fixed, or the browser would treat the widths as mere preferences and
 * squeeze the columns back to fit. Until then columns size to their content.
 *
 * With options, the table's controls on touch, while it holds the
 * selection (TableControls marks it): a bar under it with "＋ Hàng" and
 * "＋ Cột", which add a row and a column at the end, and the "Bảng ▾"
 * handle that opens its sheet. The column's "＋" is on the bar too, not at
 * the table's right edge: a table fills the width, so room kept for it there
 * would make a table that fits a phone scroll sideways, and over the table
 * it would cover the last column's text. An island (contenteditable=false),
 * its events and changes its own, drawn only then: never between a caret
 * outside the table and what a Backspace would join it to, which on Android
 * the browser could take. CSS shows it in an editor that can be edited now.
 * A button acts on the table as it is when tapped; update() only draws them
 * again.
 */
class SizedTableView extends TableView {
  // The wrapper, which scrolls sideways.
  private readonly scroller: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly addRow: HTMLButtonElement;
  private readonly addRowText: HTMLElement;
  private readonly addColumn: HTMLButtonElement;
  private readonly addColumnText: HTMLElement;
  private readonly handle: HTMLButtonElement;
  private readonly handleText: HTMLElement;
  private readonly stopLanguage: () => void;
  private active = false;

  public constructor(
    node: ProseMirrorNode,
    cellMinWidth: number,
    private readonly editorView: EditorView,
    attributes: Record<string, unknown>,
    private readonly getPos: () => number | undefined,
    decorations: readonly Decoration[],
    private readonly options: TableViewOptions | null,
  ) {
    super(node, cellMinWidth, editorView, attributes);
    this.markWidths();
    this.scroller = this.dom;

    this.addRowText = document.createElement('span');
    this.addRow = islandButton('zre-table__add-row', () => this.act('addRow'), icon('add'), this.addRowText);
    this.addColumnText = document.createElement('span');
    this.addColumn = islandButton(
      'zre-table__add-column',
      () => this.act('addColumn'),
      icon('add'),
      this.addColumnText,
    );
    this.handleText = document.createElement('span');
    this.handle = islandButton('zre-table__handle', () => this.act('options'), this.handleText, icon('expand_more'));
    this.handle.setAttribute('aria-haspopup', 'dialog');
    this.bar = document.createElement('div');
    this.bar.className = 'zre-table__bar';
    this.bar.setAttribute('contenteditable', 'false');
    this.bar.append(this.addRow, this.addColumn, this.handle);

    this.dom = document.createElement('div');
    this.dom.className = 'zre-table';
    this.dom.append(this.scroller);
    this.stopLanguage = options ? onLanguageChange(editorView, () => this.draw()) : () => undefined;
    this.show(decorations);
  }

  public override update(node: ProseMirrorNode, decorations: readonly Decoration[] = []): boolean {
    const updated = super.update(node);
    if (updated) {
      this.markWidths();
      this.show(decorations);
    }

    return updated;
  }

  /** The controls' events are their own: no selection, no drag. */
  public stopEvent(event: Event): boolean {
    return event.target instanceof globalThis.Node && this.isControl(event.target);
  }

  /** The controls are this view's own, a selection in them too; TableView ignores the rest outside the table's rows. */
  public override ignoreMutation(mutation: ViewMutationRecord): boolean {
    return this.isControl(mutation.target) || super.ignoreMutation(mutation);
  }

  public destroy(): void {
    this.stopLanguage();
  }

  private isControl(target: globalThis.Node): boolean {
    return this.bar.contains(target);
  }

  // Outside the content: TableView's ignoreMutation keeps ProseMirror from reading it back.
  private markWidths(): void {
    this.table.toggleAttribute('data-column-widths', hasColumnWidths(this.node));
  }

  /** The bar while the table holds the selection (its decoration from TableControls), drawn again on each change. */
  private show(decorations: readonly Decoration[]): void {
    const active =
      this.options !== null &&
      decorations.some((decoration) => (decoration.spec as Record<string, unknown>)[ACTIVE_TABLE] === true);
    if (active !== this.active) {
      this.active = active;
      this.dom.classList.toggle('zre-table--active', active);
      if (active) {
        this.dom.append(this.bar);
      } else {
        this.bar.remove();
      }
    }
    this.draw();
  }

  /** The controls' words, in the editor's language; none where the table may not be changed from them. */
  private draw(): void {
    if (!this.options || !this.active) {
      return;
    }
    const words = this.options.words();
    setHidden(this.bar, !this.options.offer());
    setText(this.addRowText, words.row);
    setAttr(this.addRow, 'aria-label', words.addRow);
    setText(this.addColumnText, words.column);
    setAttr(this.addColumn, 'aria-label', words.addColumn);
    setText(this.handleText, words.handle);
    setAttr(this.handle, 'aria-label', words.options);
  }

  /** A button's action on the table as it is at the tap; nothing once it is gone, or where it may not change. */
  private act(action: TableAction): void {
    const pos = this.getPos();
    if (pos === undefined || !this.editorView.editable || !this.options?.offer()) {
      return;
    }
    const actions = this.options.actions();
    if (action === 'options') {
      actions.options(pos, this.handle);

      return;
    }
    actions[action](pos);
    if (action === 'addColumn') {
      // The new column into view: a wide table may end out of sight.
      this.scroller.scrollLeft = this.scroller.scrollWidth;
    }
  }
}

/**
 * Wraps editor-core's table extension (createSchemaExtensions' `extend`): a
 * view only, the schema is unchanged. With options, it draws the table's
 * controls on touch (TableControls marks the table they are for).
 */
export function withTableView(table: AnyExtension, options: TableViewOptions | null = null): AnyExtension {
  return (table as Node).extend({
    addNodeView() {
      return ({ node, view, HTMLAttributes, getPos, decorations }) =>
        new SizedTableView(node, CELL_MIN_WIDTH, view, HTMLAttributes, getPos, decorations, options);
    },
  });
}
