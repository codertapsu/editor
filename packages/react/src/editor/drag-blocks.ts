import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, NodeSelection, Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import type { Block } from '../models/block.model.js';

import { isListItem } from './blocks.js';

/**
 * A place a dragged block can go to, between two others or at either end of
 * them: where in the document, and where on the page, measured from the
 * text's own corner, so that scrolling leaves it as it is. `own`: right
 * before or after the block itself, where it stays as it is.
 */
export interface Gap {
  pos: number;
  y: number;
  left: number;
  right: number;
  own: boolean;
}

/** Places this close to each other, in pixels, are at one height: the end of a list, and of the list in it. */
const SAME_HEIGHT = 6;

/**
 * The block at a place in the document, as the dock's block actions take
 * it (blockAt): the list item it is in, else its top-level block, a callout
 * or a table whole. `inside` is the start of the innermost node there, -1
 * for none, as posAtCoords gives both.
 */
export function blockAround(doc: ProseMirrorNode, { pos, inside }: { pos: number; inside: number }): Block | null {
  const at = inside < 0 ? pos : inside;
  const itself = doc.nodeAt(at);
  if (itself && isListItem(itself)) {
    return { node: itself, pos: at };
  }
  const $at = doc.resolve(at);
  for (let depth = $at.depth; depth > 0; depth -= 1) {
    if (isListItem($at.node(depth))) {
      return { node: $at.node(depth), pos: $at.before(depth) };
    }
  }
  if ($at.depth > 0) {
    return { node: $at.node(1), pos: $at.before(1) };
  }

  return itself ? { node: itself, pos: at } : null;
}

/** Whether a block has anywhere else to go, by the document alone: another place in a list for an item, or beside another block. */
export function canGoElsewhere(doc: ProseMirrorNode, { node, pos }: Block): boolean {
  if (!isListItem(node)) {
    return doc.childCount > 1;
  }
  let found = false;
  doc.descendants((each, at) => {
    // The item's own list counts for the others in it.
    found ||= Boolean(each.type.contentMatch.matchType(node.type)) && (each.childCount > 1 || at + 1 !== pos);

    return !found && at !== pos && !each.isTextblock;
  });

  return found;
}

/** The middle of a block's first line of words, as high as it is on the screen; near its top for one with none, a picture say. */
export function firstLineOf(view: EditorView, { node, pos }: Block): number | null {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) {
    return null;
  }
  const inside = node.isTextblock ? 1 : node.firstChild?.isTextblock ? 2 : 0;
  const line = inside ? view.coordsAtPos(pos + inside) : null;

  return line ? (line.top + line.bottom) / 2 : dom.getBoundingClientRect().top + 14;
}

/** Where a node is drawn, from the text's own corner; null for one not showing, in a closed section say. */
function boxOf(
  view: EditorView,
  pos: number,
  origin: DOMRect,
): { top: number; bottom: number; left: number; right: number } | null {
  const dom = view.nodeDOM(pos);
  const box = dom instanceof Element ? dom.getBoundingClientRect() : null;

  return box && box.width > 0
    ? {
        top: box.top - origin.top,
        bottom: box.bottom - origin.top,
        left: box.left - origin.left,
        right: box.right - origin.left,
      }
    : null;
}

/**
 * Where a block can go: a list item to any place in a list that takes its
 * kind, its own or another; any other block to between two top-level ones.
 * Where it is now, too (Gap.own), but not into itself.
 */
export function gapsFor(view: EditorView, block: Block): Gap[] {
  const { doc } = view.state;
  const origin = view.dom.getBoundingClientRect();
  const end = block.pos + block.node.nodeSize;
  const gaps: Gap[] = [];
  const add = (pos: number, y: number, left: number, right: number) => {
    if (pos <= block.pos || pos >= end) {
      gaps.push({ pos, y, left, right, own: pos === block.pos || pos === end });
    }
  };
  const among = (parent: ProseMirrorNode, start: number) => {
    let above: number | null = null;
    parent.forEach((child, offset, index) => {
      const pos = start + offset;
      const box = boxOf(view, pos, origin);
      if (!box) {
        return;
      }
      const { top, bottom, left, right } = box;
      add(pos, above === null ? top : (above + top) / 2, left, right);
      above = bottom;
      if (index === parent.childCount - 1) {
        add(pos + child.nodeSize, bottom, left, right);
      }
    });
  };
  if (isListItem(block.node)) {
    doc.descendants((node, pos) => {
      if (node.type.contentMatch.matchType(block.node.type)) {
        among(node, pos + 1);
      }

      return !node.isTextblock;
    });
  } else {
    among(doc, 0);
  }

  return gaps;
}

/**
 * The gap a pointer is at, from the text's own corner: the nearest by its
 * height. Of several at that height, the end of a list and of the list it
 * is in, the innermost whose start the pointer is not left of: moved to the
 * right, a block goes deeper. Null where the block would stay as it is: over
 * itself, and nearer to it than to the next place, so that one picked up and
 * let go of moves nowhere.
 */
export function gapAt(gaps: readonly Gap[], x: number, y: number): Gap | null {
  const [above, below] = gaps.filter(({ own }) => own);
  if (above && below && y > above.y && y < below.y) {
    return null;
  }
  const far = (gap: Gap) => Math.abs(gap.y - y);
  const nearest = gaps.reduce<Gap | null>((best, gap) => (best && far(best) <= far(gap) ? best : gap), null);
  if (!nearest) {
    return null;
  }
  const level = gaps.filter((gap) => Math.abs(gap.y - nearest.y) <= SAME_HEIGHT).sort((a, b) => a.left - b.left);
  const at = level.filter(({ left }) => left <= x).at(-1) ?? level[0];

  return at && !at.own ? at : null;
}

/**
 * The block taken from where it is and put at `to`, a gap's place: one
 * transaction, one undo step. A list it leaves empty goes with it. The
 * selection stays in it, at the same place, where it was in it; else where
 * it is. Null where it would not move, or may not go there.
 *
 * Unlike a move by one place (moveBlock), the block itself is taken out and
 * put in again: in a shared note, somebody typing in it at that very moment
 * loses what is on its way.
 */
export function moveTo(state: EditorState, { node, pos }: Block, to: number): Transaction | null {
  const { doc, selection } = state;
  const end = pos + node.nodeSize;
  const $to = doc.resolve(to);
  if ((to >= pos && to <= end) || !$to.parent.canReplaceWith($to.index(), $to.index(), node.type)) {
    return null;
  }
  const $pos = doc.resolve(pos);
  const alone = $pos.depth > 0 && $pos.parent.childCount === 1;
  const [start, stop] = alone ? [$pos.before(), $pos.after()] : [pos, end];
  const tr = state.tr.insert(to, node);
  const inserted = tr.steps.length;
  tr.delete(tr.mapping.map(start), tr.mapping.map(stop, -1));
  const shift = tr.mapping.slice(inserted).map(to, -1) - pos;
  if (selection.from >= pos && selection.to <= end) {
    tr.setSelection(
      selection instanceof NodeSelection
        ? NodeSelection.create(tr.doc, selection.from + shift)
        : selection instanceof TextSelection
          ? TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift)
          : Selection.near(tr.doc.resolve(pos + shift + 1)),
    );
  }

  return closeHistory(tr);
}

/** The block selected, as a press on its handle does: its words, else the block itself. */
export function selectBlock(state: EditorState, { node, pos }: Block): Transaction {
  const first = Selection.findFrom(state.doc.resolve(pos + 1), 1, true);
  const last = Selection.findFrom(state.doc.resolve(pos + node.nodeSize - 1), -1, true);

  return state.tr.setSelection(
    first && last && first.from >= pos && last.to <= pos + node.nodeSize && !node.isAtom
      ? TextSelection.between(first.$from, last.$to)
      : NodeSelection.create(state.doc, pos),
  );
}
