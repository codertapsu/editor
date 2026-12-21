import type { Editor } from '@tiptap/core';
import { useEffect, useRef } from 'react';

import { currentHeading } from '../editor/outline.js';
import type { Store } from '../editor/store.js';
import { keepFocus } from '../mobile/dock-button.js';
import { OutlineList } from '../mobile/outline-list.js';
import type { OutlineHeading } from '../models/outline-heading.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

interface OutlinePanelProps {
  editor: Editor;
  headings: Store<readonly OutlineHeading[]>;
  /** Set here while the panel shows: the heading where the reader is. */
  current: Store<number | null>;
  /** Where each heading starts, as useOutline last read them. */
  positions: { readonly current: readonly number[] };
  /** An entry clicked: the caret goes to its heading, which is scrolled to. */
  onChoose: (index: number) => void;
  /** Close; `inside`: focus was in the panel (Tab, Enter), and goes back to the text. */
  onClose: (inside: boolean) => void;
  translate: EditorTranslate;
}

/**
 * The outline as a panel at the text's end (useOutline), on an editor wide
 * enough with a mouse: a landmark of its own, sticky as the page scrolls,
 * after the text in the order of Tab. A click leaves focus in the text
 * (keepFocus), so the caret it moves is the one being typed with.
 *
 * While it shows, it marks where the reader is (currentHeading): the heading
 * the caret is in while focus is in the editor or its controls, else the
 * last heading the page has scrolled past.
 */
export function OutlinePanel({
  editor,
  headings,
  current,
  positions,
  onChoose,
  onClose,
  translate: t,
}: OutlinePanelProps) {
  const panel = useRef<HTMLElement>(null);
  const name = t('rich-editor.outline', 'Outline');

  // At most once a frame, after a change, a scroll (the page's or a box's),
  // or focus moving in the editor's root, which holds the panel.
  useEffect(() => {
    const root = panel.current?.closest<HTMLElement>('.zre');
    if (!root) {
      return undefined;
    }
    const view = root.ownerDocument.defaultView ?? window;
    let frame = 0;
    const update = () => {
      frame = 0;
      const active = root.ownerDocument.activeElement;
      current.set(currentHeading(editor.view, positions.current, Boolean(active && root.contains(active))));
    };
    const later = () => {
      if (!frame) {
        frame = view.requestAnimationFrame(update);
      }
    };
    update();
    editor.on('transaction', later);
    root.addEventListener('focusin', later);
    root.addEventListener('focusout', later);
    view.addEventListener('scroll', later, { capture: true, passive: true });
    view.addEventListener('resize', later);

    return () => {
      view.cancelAnimationFrame(frame);
      editor.off('transaction', later);
      root.removeEventListener('focusin', later);
      root.removeEventListener('focusout', later);
      view.removeEventListener('scroll', later, { capture: true });
      view.removeEventListener('resize', later);
    };
  }, [editor, current, positions]);

  return (
    <nav ref={panel} className="zre-outline zre-outline--panel" aria-label={name}>
      <div className="zre-outline__frame">
        <div className="zre-outline__header">
          <strong className="zre-outline__title">{name}</strong>
          <button
            type="button"
            className="zre-outline__close"
            aria-label={t('rich-editor.outline-close', 'Close outline')}
            {...keepFocus}
            onClick={() => onClose(Boolean(panel.current?.contains(document.activeElement)))}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        <OutlineList headings={headings} current={current} onChoose={onChoose} keepFocus translate={t} />
      </div>
    </nav>
  );
}
