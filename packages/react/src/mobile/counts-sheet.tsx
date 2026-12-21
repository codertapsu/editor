import { textLanguage } from '@codertapsu/editor-render';
import { useEffect, useRef, useSyncExternalStore } from 'react';

import { formatCount, readingTime } from '../counts-footer.js';
import { useEditorHost } from '../editor-host.js';
import type { EditorCounts } from '../models/editor-counts.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { SheetShell } from './sheet-shell.js';

interface CountsSheetProps {
  open: boolean;
  counts: EditorCounts;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Close, Escape or a tap outside. */
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * "Info" from the "⋯" sheet, on touch, where no status line shows under the
 * text: a note's words, characters and reading time, each beside its name.
 * Counted as it opens, and kept as the note changes while it is open, by a
 * collaborator say. It opens with the keyboard down, in its place, as the
 * sheet it came from did, and focus starts on Close: there is nothing else
 * to do in it.
 */
export function CountsSheet(props: CountsSheetProps) {
  return props.open ? <OpenCountsSheet {...props} /> : null;
}

// Mounted only while open: the counts are followed only then.
function OpenCountsSheet({ counts, container, onClose, translate: t }: CountsSheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const stats = useSyncExternalStore(counts.subscribe, counts.get);
  const language = textLanguage(useEditorHost().i18n?.locale());

  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('.zre-sheet__close')?.focus({ preventScroll: true });
  }, []);

  return (
    <SheetShell
      title={t('rich-editor.counts-info', 'Info')}
      container={container}
      panelRef={panel}
      onClose={onClose}
      translate={t}>
      <dl className="zre-counts-sheet">
        <div className="zre-counts-sheet__row">
          <dt>{t('rich-editor.counts-words-label', 'Words')}</dt>
          <dd>{formatCount(stats.words, language)}</dd>
        </div>
        <div className="zre-counts-sheet__row">
          <dt>{t('rich-editor.counts-characters-label', 'Characters')}</dt>
          <dd>{formatCount(stats.characters, language)}</dd>
        </div>
        <div className="zre-counts-sheet__row">
          <dt>{t('rich-editor.counts-reading-label', 'Reading time')}</dt>
          <dd>{readingTime(stats, language, t)}</dd>
        </div>
      </dl>
    </SheetShell>
  );
}
