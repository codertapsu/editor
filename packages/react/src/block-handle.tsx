import { Selection, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { blockAround, type Gap, gapAt, gapsFor, moveTo, selectBlock } from './editor/drag-blocks.js';
import { findAgain, trackChanges } from './editor/track-changes.js';
import { closeUndoStep } from './editor/undo-step.js';
import { Icon } from './mobile/dock-button.js';
import { swallowEscapeKeyup } from './mobile/insert-sheet.js';
import type { Block } from './models/block.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

/** A press that moves less than this, in pixels, is a click. */
const DRAG_FROM = 4;
/** This close to the top or the bottom of what scrolls, a drag scrolls it, faster the closer. */
const SCROLL_WITHIN = 56;
const SCROLL_STEP = 14;

interface BlockHandleProps {
  editor: Editor;
  translate: EditorTranslate;
}

/** The handle's place: beside the first line of a block, from the editor's own corner. */
interface HandlePlace {
  block: Block;
  top: number;
}

/** Where the block being dragged would land, and where it is, from the editor's own corner. */
interface DragShown {
  line: { top: number; left: number; width: number } | null;
  shade: { top: number; left: number; width: number; height: number };
}

/** The editor's own box, which the handle and the line are drawn in. */
const rootOf = (editor: Editor): HTMLElement | null => editor.view.dom.closest<HTMLElement>('.zre');

/** What scrolls the text: the nearest box around it that does, else the page. */
function scrollerOf(element: Element): Element | null {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight) {
      return box;
    }
  }

  return document.scrollingElement;
}

/** Scrolls by a step where the pointer is close to an edge; whether it did. */
function scrollAt(scroller: Element | null, y: number): boolean {
  if (!scroller) {
    return false;
  }
  const page = scroller === document.scrollingElement;
  const box = scroller.getBoundingClientRect();
  const [top, bottom] = page ? [0, window.innerHeight] : [box.top, box.bottom];
  const over = Math.max(0, SCROLL_WITHIN - (y - top)) - Math.max(0, SCROLL_WITHIN - (bottom - y));
  const before = scroller.scrollTop;
  scroller.scrollTop -= Math.max(-1, Math.min(1, over / SCROLL_WITHIN)) * SCROLL_STEP;

  return scroller.scrollTop !== before;
}

/** Whether the writer sees their caret: the text has the focus, and the caret is on the screen. */
function caretInSight({ state, view }: Editor): boolean {
  if (!view.hasFocus()) {
    return false;
  }
  const { top, bottom } = view.coordsAtPos(state.selection.head);

  return bottom > 0 && top < window.innerHeight;
}

/**
 * A grip at the text's left edge, beside the block the mouse is over: a list
 * item, else a top-level block, as the dock's block actions take them. Pulled,
 * it moves the block to between two others, where a line shows; let go of, it
 * lands there as one undo step. Escape calls it off. A click selects the
 * block. Close to the edge of the screen it scrolls.
 *
 * With a mouse only, and hidden from assistive tech: a finger and the
 * keyboard have Move up and Move down in the dock, and Alt+Shift+↑ and ↓. It
 * is drawn over the text's own margin, so nothing moves to make room for it.
 *
 * A collaborator's change meanwhile is followed: the block is found again and
 * the places read anew; a block that is gone ends the drag.
 */
export function BlockHandle({ editor, translate: t }: BlockHandleProps) {
  const [place, setPlace] = useState<HandlePlace | null>(null);
  const [drag, setDrag] = useState<DragShown | null>(null);
  const handle = useRef<HTMLDivElement>(null);
  // The press under way: the block, where the pointer is, and, once it is a drag, where the block can go.
  const press = useRef<{
    block: Block;
    from: { x: number; y: number };
    at: { x: number; y: number };
    gaps: Gap[] | null;
    gap: Gap | null;
    stop: () => void;
  } | null>(null);

  // Where the mouse is: over which block. Read once a frame, and not while a button is down (a selection being made).
  useEffect(() => {
    const element = rootOf(editor);
    if (!element) {
      return undefined;
    }
    let frame = 0;
    const find = (y: number) => {
      const { view } = editor;
      if (editor.isDestroyed || press.current) {
        return;
      }
      const text = view.dom.getBoundingClientRect();
      const found = y >= text.top && y <= text.bottom ? view.posAtCoords({ left: text.right - 8, top: y }) : null;
      const block = found && blockAround(view.state.doc, found);
      const dom = block && view.nodeDOM(block.pos);
      if (!block || !(dom instanceof HTMLElement)) {
        setPlace(null);

        return;
      }
      // Beside its first line of words, else beside its top.
      const inside = block.node.isTextblock ? 1 : block.node.firstChild?.isTextblock ? 2 : 0;
      const line = inside ? view.coordsAtPos(block.pos + inside) : null;
      const middle = line ? (line.top + line.bottom) / 2 : dom.getBoundingClientRect().top + 14;
      const top = Math.round(middle - element.getBoundingClientRect().top);
      setPlace((now) =>
        now?.top === top && now.block.pos === block.pos && now.block.node === block.node ? now : { block, top },
      );
    };
    const away = () => {
      cancelAnimationFrame(frame);
      if (!press.current) {
        setPlace(null);
      }
    };
    // Over the text, or the grip itself. A bar can lie over the text, and the dock goes as a sheet opens from it, which
    // moves the text up under the mouse: neither is a mouse over a block.
    const moved = ({ target, pointerType, buttons, clientY }: PointerEvent) => {
      const text = editor.view.dom.parentElement;
      if (!(target instanceof Node && (text?.contains(target) || handle.current?.contains(target)))) {
        away();

        return;
      }
      cancelAnimationFrame(frame);
      if (pointerType === 'mouse' && buttons === 0) {
        frame = requestAnimationFrame(() => find(clientY));
      }
    };
    // It would stand beside what was there before, and drag it from there: it comes back with the mouse.
    const changed = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged) {
        away();
      }
    };
    element.addEventListener('pointermove', moved);
    element.addEventListener('pointerleave', away);
    editor.on('transaction', changed);

    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointermove', moved);
      element.removeEventListener('pointerleave', away);
      editor.off('transaction', changed);
    };
  }, [editor]);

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
    setPlace(null);
  };

  /** The press is a drag from here on: where the block can go, the scrolling at the edges, Escape, others' changes. */
  const begin = (current: NonNullable<typeof press.current>) => {
    current.gaps = gapsFor(editor.view, current.block);
    let changes = trackChanges(editor);
    const scroller = scrollerOf(editor.view.dom);
    let frame = 0;
    const scroll = () => {
      if (scrollAt(scroller, current.at.y)) {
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

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !place) {
      return;
    }
    // The text keeps the focus it has, and the selection.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = { x: event.clientX, y: event.clientY };
    press.current = { block: place.block, from: at, at, gaps: null, gap: null, stop: () => undefined };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = press.current;
    if (!current) {
      return;
    }
    current.at = { x: event.clientX, y: event.clientY };
    if (!current.gaps) {
      if (Math.hypot(current.at.x - current.from.x, current.at.y - current.from.y) < DRAG_FROM) {
        return;
      }
      begin(current);
    }
    show();
  };
  const onPointerUp = () => {
    const current = press.current;
    if (!current) {
      return;
    }
    const { block, gaps, gap } = current;
    end();
    if (!editor.isEditable) {
      return;
    }
    if (!gaps) {
      editor.view.dispatch(selectBlock(editor.state, block));
      editor.view.focus();

      return;
    }
    // So that Mod-Z takes the move back at once and the page stays with the block: an Undo needs the text's focus, and
    // scrolls to the caret. A caret out of sight goes to the block, before the move, and an Undo puts it back there.
    if (gap && !caretInSight(editor)) {
      const { doc, tr } = editor.state;
      editor.view.dispatch(tr.setSelection(Selection.near(doc.resolve(block.pos))));
      editor.view.focus();
    }
    const tr = gap && moveTo(editor.state, block, gap.pos);
    if (tr) {
      closeUndoStep(editor);
      editor.view.dispatch(tr);
      closeUndoStep(editor);
    }
  };

  // The hand holds it, wherever over the page the pointer is.
  const dragging = drag !== null;
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('zre-dragging-block', dragging);

    return () => document.documentElement.classList.remove('zre-dragging-block');
  }, [dragging]);

  return (
    <>
      {drag && <div className="zre-block-shade" aria-hidden="true" style={drag.shade} />}
      {drag?.line && <div className="zre-block-line" aria-hidden="true" style={drag.line} />}
      {place && (
        <div
          ref={handle}
          className="zre-block-handle"
          aria-hidden="true"
          title={t('rich-editor.block-drag', 'Drag to move')}
          style={{ top: place.top }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={end}>
          <Icon name="drag_indicator" />
        </div>
      )}
    </>
  );
}
