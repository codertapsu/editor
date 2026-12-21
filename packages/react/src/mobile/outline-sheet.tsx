import { useEffect, useRef } from 'react';

import type { Store } from '../editor/store.js';
import type { OutlineHeading } from '../models/outline-heading.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { OutlineList } from './outline-list.js';
import { SheetShell } from './sheet-shell.js';

interface OutlineSheetProps {
  open: boolean;
  headings: Store<readonly OutlineHeading[]>;
  current: Store<number | null>;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** An entry chosen: the sheet closes and the heading is gone to, inside the same tap. */
  onChoose: (index: number) => void;
  /** Closed with nothing chosen: Close, Escape or a tap outside. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * The outline as a sheet (useOutline), where there is no room for the
 * panel: on a phone, in the keyboard's place, as More's other entries open,
 * and on a narrow editor with a mouse, as a dialog. Focus starts on the
 * heading marked as where the reader is, else on the first.
 */
export function OutlineSheet({
  open,
  headings,
  current,
  container,
  onChoose,
  onClose,
  translate: t,
}: OutlineSheetProps) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const entry =
      panel.current?.querySelector<HTMLElement>('.zre-outline__entry[aria-current]') ??
      panel.current?.querySelector<HTMLElement>('.zre-outline__entry');
    entry?.focus({ preventScroll: true });
    // Into view in the sheet's own list, which may scroll: the page is under the backdrop.
    entry?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <SheetShell
      title={t('rich-editor.outline', 'Outline')}
      container={container}
      panelRef={panel}
      onClose={onClose}
      translate={t}>
      <div className="zre-outline zre-outline--sheet">
        <OutlineList headings={headings} current={current} onChoose={onChoose} translate={t} />
      </div>
    </SheetShell>
  );
}
