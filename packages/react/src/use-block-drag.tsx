import { Selection, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { type Gap, gapAt, gapsFor, moveTo } from './editor/drag-blocks.js';
import { findAgain, trackChanges } from './editor/track-changes.js';
import { closeUndoStep } from './editor/undo-step.js';
import { swallowEscapeKeyup } from './mobile/insert-sheet.js';
import type { Block } from './models/block.model.js';

/** This close to the top or the bottom of what scrolls, a drag scrolls it, faster the closer. */
const SCROLL_WITHIN = 56;
const SCROLL_STEP = 14;

interface BlockDragOptions {
  /** How far a press moves, in pixels, before it is a drag. */
  from: number;
  /** A drag over sooner than this, in milliseconds, moves nothing. */
  least: number;
  /** The top and the bottom of what shows of the page: a drag close to either scrolls. */
  seen: () => readonly [number, number];
  /** A press that was no drag. */
  onPress: (block: Block, at: PointerPlace) => void;
  /** The press is over, whatever came of it. */
  onEnd: () => void;
}

/** Where a pointer is on the screen. */
export interface PointerPlace {
  x: number;
  y: number;
}

interface BlockDrag {
  /** The shade over the block and the line where it would land, while one is dragged. */
  drawn: ReactNode;
  /** Whether a grip is held: what it stands beside stays. */
  holding: () => boolean;
  /** For the grip of a block: what it does with the pointer that holds it. */
  hold: (block: Block) => GripEvents;
}

type GripEvents = Record<
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel',
  (event: ReactPointerEvent<HTMLElement>) => void
>;

/** Where the block being dragged would land, and where it is, from the editor's own corner. */
interface DragShown {
  line: { top: number; left: number; width: number } | null;
  shade: { top: number; left: number; width: number; height: number };
}

/** The editor's own box, which the grip and the line are drawn in. */
export const rootOf = (editor: Editor): HTMLElement | null => editor.view.dom.closest<HTMLElement>('.zre');

/** What scrolls the text: the nearest box around it that does, else the page. */
function scrollerOf(element: Element): Element | null {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight) {
      return box;
    }
  }

  return document.scrollingElement;
}

/** Scrolls by a step where the pointer is close to an edge of what shows; whether it did. */
function scrollAt(scroller: Element | null, y: number, [from, to]: readonly [number, number]): boolean {
  if (!scroller) {
    return false;
  }
  const box = scroller === document.scrollingElement ? null : scroller.getBoundingClientRect();
  const top = Math.max(from, box?.top ?? from);
  const bottom = Math.min(to, box?.bottom ?? to);
  const over = Math.max(0, SCROLL_WITHIN - (y - top)) - Math.max(0, SCROLL_WITHIN - (bottom - y));
  const before = scroller.scrollTop;
  scroller.scrollTop -= Math.max(-1, Math.min(1, over / SCROLL_WITHIN)) * SCROLL_STEP;

  return scroller.scrollTop !== before;
}

/** Whether the writer sees their caret: the text has the focus, and the caret is on the screen. */
function caretInSight({ state, view }: Editor, [from, to]: readonly [number, number]): boolean {
  if (!view.hasFocus()) {
    return false;
  }
  const { top, bottom } = view.coordsAtPos(state.selection.head);

  return bottom > from && top < to;
}

/**
 * A block dragged by a grip: pulled, it goes to between two others, where a
 * line shows; let go of, it lands there as one undo step. Over its own place
 * it stays, and Escape calls it off. Close to an edge of what shows of the
 * page, that scrolls.
 *
 * A collaborator's change meanwhile is followed: the block is found again and
 * the places read anew; a block that is gone ends the drag.
 */
export function useBlockDrag(editor: Editor, options: BlockDragOptions): BlockDrag {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [drag, setDrag] = useState<DragShown | null>(null);
  // The press under way: the block, where the pointer is, and, once it is a drag, where the block can go.
  const press = useRef<{
    block: Block;
    pointer: number;
    since: number;
    from: PointerPlace;
    at: PointerPlace;
    gaps: Gap[] | null;
    gap: Gap | null;
    stop: () => void;
  } | null>(null);

  /** Draws where the block is and where it would land. */
  const show = () => {
    const current = press.current;
    const element = rootOf(editor);
    if (!current?.gaps || !element) {
      return;
    }
    const text = editor.view.dom.getBoundingClientRect();
    const corner = element.getBoundingClientRect();
    const [dx, dy] = [text.left - corner.left, text.top - corner.top];
    current.gap = gapAt(current.gaps, current.at.x - text.left, current.at.y - text.top);
    const dom = editor.view.nodeDOM(current.block.pos);
    const box = dom instanceof Element ? dom.getBoundingClientRect() : text;
    const { gap } = current;
    setDrag({
      line: gap && { top: gap.y + dy, left: gap.left + dx, width: gap.right - gap.left },
      shade: { top: box.top - corner.top, left: box.left - corner.left, width: box.width, height: box.height },
    });
  };

  const end = () => {
    press.current?.stop();
    press.current = null;
    setDrag(null);
    latest.current.onEnd();
  };

  /** The press is a drag from here on: where the block can go, the scrolling at the edges, Escape, others' changes. */
  const begin = (current: NonNullable<typeof press.current>) => {
    current.gaps = gapsFor(editor.view, current.block);
    let changes = trackChanges(editor);
    const scroller = scrollerOf(editor.view.dom);
    let frame = 0;
    const scroll = () => {
      if (scrollAt(scroller, current.at.y, latest.current.seen())) {
        show();
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    const changed = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) {
        return;
      }
      const { doc } = editor.state;
      const { node, pos } = current.block;
      const now = findAgain(doc, changes, pos, (each) => each.eq(node));
      changes.stop();
      const found = now === null ? null : doc.nodeAt(now);
      if (now === null || !found) {
        end();

        return;
      }
      changes = trackChanges(editor);
      current.block = { node: found, pos: now };
      // Once it is drawn: the places are read from the page.
      requestAnimationFrame(() => {
        if (press.current === current) {
          current.gaps = gapsFor(editor.view, current.block);
          show();
        }
      });
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        swallowEscapeKeyup();
        end();
      }
    };
    editor.on('transaction', changed);
    window.addEventListener('keydown', key, true);
    current.stop = () => {
      cancelAnimationFrame(frame);
      changes.stop();
      editor.off('transaction', changed);
      window.removeEventListener('keydown', key, true);
    };
  };

  // Taken out in the middle of a drag, or no longer taking edits.
  useEffect(() => () => press.current?.stop(), []);
  const holding = useCallback(() => press.current !== null, []);

  /** The block to where the line shows. */
  const drop = (block: Block, gap: Gap) => {
    const { doc, selection, tr: caret } = editor.state;
    const inIt = selection.from >= block.pos && selection.to <= block.pos + block.node.nodeSize;
    // So that Mod-Z takes the move back at once and the page stays with the block: an Undo needs the text's focus, and
    // scrolls to the caret. A caret out of sight goes to the block, before the move, and an Undo puts it back there.
    // One that somebody writes with in the block itself stays where it is in it.
    if (!(inIt && editor.view.hasFocus()) && !caretInSight(editor, latest.current.seen())) {
      editor.view.dispatch(caret.setSelection(Selection.near(doc.resolve(block.pos))));
      editor.view.focus();
    }
    const tr = moveTo(editor.state, block, gap.pos);
    if (tr) {
      closeUndoStep(editor);
      editor.view.dispatch(tr);
      closeUndoStep(editor);
    }
  };

  const hold = (block: Block): GripEvents => ({
    onPointerDown: (event) => {
      if (event.button !== 0 || press.current) {
        return;
      }
      // The text keeps the focus it has, and the selection.
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const at = { x: event.clientX, y: event.clientY };
      press.current = {
        block,
        pointer: event.pointerId,
        since: event.timeStamp,
        from: at,
        at,
        gaps: null,
        gap: null,
        stop: () => undefined,
      };
    },
    onPointerMove: (event) => {
      const current = press.current;
      if (current?.pointer !== event.pointerId) {
        return;
      }
      current.at = { x: event.clientX, y: event.clientY };
      if (!current.gaps) {
        if (Math.hypot(current.at.x - current.from.x, current.at.y - current.from.y) < latest.current.from) {
          return;
        }
        begin(current);
      }
      show();
    },
    onPointerUp: (event) => {
      const current = press.current;
      if (current?.pointer !== event.pointerId) {
        return;
      }
      const { block: held, at, gaps, gap, since } = current;
      end();
      if (!editor.isEditable) {
        return;
      }
      if (!gaps) {
        latest.current.onPress(held, at);
      } else if (gap && event.timeStamp - since >= latest.current.least) {
        drop(held, gap);
      }
    },
    onPointerCancel: (event) => {
      if (press.current?.pointer === event.pointerId) {
        end();
      }
    },
  });

  // The hand holds it, wherever over the page the pointer is.
  const dragging = drag !== null;
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('zre-dragging-block', dragging);

    return () => document.documentElement.classList.remove('zre-dragging-block');
  }, [dragging]);

  return {
    drawn: drag && (
      <>
        <div className="zre-block-shade" aria-hidden="true" style={drag.shade} />
        {drag.line && <div className="zre-block-line" aria-hidden="true" style={drag.line} />}
      </>
    ),
    holding,
    hold,
  };
}
