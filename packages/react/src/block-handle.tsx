import { TextSelection, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';

import { blockAt } from './editor/blocks.js';
import { blockAround, canGoElsewhere, firstLineOf, selectBlock } from './editor/drag-blocks.js';
import { Icon } from './mobile/dock-button.js';
import { keyboardState } from './mobile/keyboard.js';
import type { Block } from './models/block.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';
import { type PointerPlace, rootOf, useBlockDrag } from './use-block-drag.js';

/** A press that moves less than this, in pixels, is a click; a finger is never quite still. */
const DRAG_FROM = 4;
const TOUCH_DRAG_FROM = 8;
/** A finger that is gone again this soon, in milliseconds, was meant to scroll the page. */
const FLICK_MS = 200;
/** The height of a finger's grip, as editor.scss draws it. */
const TOUCH_TARGET = 44;

interface BlockHandleProps {
  editor: Editor;
  translate: EditorTranslate;
}

/** The grip's place: beside the first line of a block, from the editor's own corner. */
interface HandlePlace {
  block: Block;
  top: number;
}

/** A finger's grip has the block's whole height to stand in. */
interface TouchPlace extends HandlePlace {
  height: number;
}

const wholeWindow = (): [number, number] => [0, window.innerHeight];

/**
 * A grip at the text's left edge, beside the block the mouse is over: a list
 * item, else a top-level block, as the dock's block actions take them. Pulled,
 * it moves the block (useBlockDrag). A click selects the block.
 *
 * Hidden from assistive tech, as the finger's is: the keyboard has Move up
 * and Move down in the dock, and Alt+Shift+↑ and ↓. It is drawn over the
 * text's own margin, so nothing moves to make room for it.
 */
export function BlockHandle({ editor, translate: t }: BlockHandleProps) {
  const [place, setPlace] = useState<HandlePlace | null>(null);
  const handle = useRef<HTMLDivElement>(null);
  const { drawn, holding, hold } = useBlockDrag(editor, {
    from: DRAG_FROM,
    least: 0,
    seen: wholeWindow,
    onPress: (block) => {
      editor.view.dispatch(selectBlock(editor.state, block));
      editor.view.focus();
    },
    onEnd: () => setPlace(null),
  });

  // Where the mouse is: over which block. Read once a frame, and not while a button is down (a selection being made).
  useEffect(() => {
    const element = rootOf(editor);
    if (!element) {
      return undefined;
    }
    let frame = 0;
    const find = (y: number) => {
      const { view } = editor;
      if (editor.isDestroyed || holding()) {
        return;
      }
      const text = view.dom.getBoundingClientRect();
      const found = y >= text.top && y <= text.bottom ? view.posAtCoords({ left: text.right - 8, top: y }) : null;
      const block = found && blockAround(view.state.doc, found);
      const line = block && firstLineOf(view, block);
      if (!block || line === null) {
        setPlace(null);

        return;
      }
      const top = Math.round(line - element.getBoundingClientRect().top);
      setPlace((now) =>
        now?.top === top && now.block.pos === block.pos && now.block.node === block.node ? now : { block, top },
      );
    };
    const away = () => {
      cancelAnimationFrame(frame);
      if (!holding()) {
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
  }, [editor, holding]);

  return (
    <>
      {drawn}
      {place && (
        <div
          ref={handle}
          className="zre-block-handle"
          aria-hidden="true"
          title={t('rich-editor.block-drag', 'Drag to move')}
          style={{ top: place.top }}
          {...hold(place.block)}>
          <Icon name="drag_indicator" />
        </div>
      )}
    </>
  );
}

/** What of the page shows on a phone: above the keyboard, and the dock on it. */
function aboveTheDock(): [number, number] {
  const { top, height } = keyboardState();
  const dock = document.querySelector('.zre-dock--keyboard')?.getBoundingClientRect().top ?? Infinity;

  return [top, Math.min(top + height, dock)];
}

/**
 * A tap on the grip is for what it lies over: the box of a to-do, which a
 * finger hits from there too; else the caret goes to the line beside it.
 */
function tapThrough({ state, view }: Editor, { x, y }: PointerPlace): void {
  const box = document.elementsFromPoint(x, y).find((element) => element.matches('li > label'));
  if (box instanceof HTMLElement) {
    box.click();

    return;
  }
  const place = view.posAtCoords({ left: view.dom.getBoundingClientRect().left + 1, top: y });
  if (place && state.doc.resolve(place.pos).parent.isTextblock) {
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, place.pos)));
  }
}

/**
 * By touch: the grip beside the block the caret is in, the one the dock's
 * buttons act on, while the text has the focus and the block has somewhere
 * else to go. As large as a finger needs, over the margins of the text and of
 * the page, and in sight as long as some of the block is (editor.scss). The
 * keyboard stays as it is.
 */
export function TouchBlockHandle({ editor }: BlockHandleProps) {
  const [place, setPlace] = useState<TouchPlace | null>(null);
  const handle = useRef<HTMLDivElement>(null);
  const readAgain = useRef<() => void>(() => undefined);
  const { drawn, holding, hold } = useBlockDrag(editor, {
    from: TOUCH_DRAG_FROM,
    least: FLICK_MS,
    seen: aboveTheDock,
    onPress: (_, at) => tapThrough(editor, at),
    onEnd: () => readAgain.current(),
  });

  // Where the caret is, and whatever moves its block on the page: read once a frame, and not while the grip is held.
  useEffect(() => {
    const element = rootOf(editor);
    if (!element) {
      return undefined;
    }
    let frame = 0;
    const find = () => {
      if (editor.isDestroyed || holding()) {
        return;
      }
      const { state, view } = editor;
      const block = blockAt(state);
      const end = block ? block.pos + block.node.nodeSize : 0;
      const line =
        block && state.selection.to <= end && canGoElsewhere(state.doc, block) ? firstLineOf(view, block) : null;
      const dom = block && view.nodeDOM(block.pos);
      if (!block || line === null || !(dom instanceof HTMLElement)) {
        setPlace(null);

        return;
      }
      const corner = element.getBoundingClientRect().top;
      const top = Math.round(line - corner - TOUCH_TARGET / 2);
      const height = Math.max(TOUCH_TARGET, Math.round(dom.getBoundingClientRect().bottom - corner) - top);
      setPlace((now) =>
        now?.top === top && now.height === height && now.block.pos === block.pos && now.block.node === block.node
          ? now
          : { block, top, height },
      );
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(find);
    };
    readAgain.current = later;
    // A picture above that has loaded, the screen turned.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    sizes?.observe(editor.view.dom);
    editor.on('transaction', later);
    later();

    return () => {
      cancelAnimationFrame(frame);
      sizes?.disconnect();
      editor.off('transaction', later);
      readAgain.current = () => undefined;
    };
  }, [editor, holding]);

  // A finger that rests on it brings up no loupe and selects nothing: a phone takes both from the touch itself.
  const shown = place !== null;
  useEffect(() => {
    const element = handle.current;
    const take = (event: TouchEvent) => event.preventDefault();
    element?.addEventListener('touchstart', take, { passive: false });

    return () => element?.removeEventListener('touchstart', take);
  }, [shown]);

  return (
    <>
      {drawn}
      {place && (
        <div className="zre-block-rail" aria-hidden="true" style={{ top: place.top, height: place.height }}>
          <div ref={handle} className="zre-block-handle" {...hold(place.block)}>
            <Icon name="drag_indicator" />
          </div>
        </div>
      )}
    </>
  );
}
