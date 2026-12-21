import type { TextStats } from '@codertapsu/editor-core';
import { textLanguage } from '@codertapsu/editor-render';
import { useSyncExternalStore } from 'react';

import { useEditorHost } from './editor-host.js';
import type { EditorCounts } from './models/editor-counts.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

const formats = new Map<string, Intl.NumberFormat>();

/** A count as the editor's language writes numbers: "1,234" in English, "1.234" in Vietnamese. */
export function formatCount(count: number, language: string): string {
  let format = formats.get(language);
  if (!format) {
    format = new Intl.NumberFormat(language);
    formats.set(language, format);
  }

  return format.format(count);
}

/** The time it takes to read: "7 min read", or "Under a minute" with no words to read. */
export function readingTime(stats: TextStats, language: string, t: EditorTranslate): string {
  return stats.readingMinutes === 0
    ? t('rich-editor.counts-reading-none', 'Under a minute')
    : t('rich-editor.counts-reading', '{{ minutes }} min read', {
        minutes: formatCount(stats.readingMinutes, language),
      });
}

/** "1,234 words · 7,890 characters · 7 min read", with one word and one character said as one. */
function statusLine(stats: TextStats, language: string, t: EditorTranslate): string {
  const words = formatCount(stats.words, language);
  const characters = formatCount(stats.characters, language);

  return [
    stats.words === 1
      ? t('rich-editor.counts-word', '{{ count }} word', { count: words })
      : t('rich-editor.counts-words', '{{ count }} words', { count: words }),
    stats.characters === 1
      ? t('rich-editor.counts-character', '{{ count }} character', { count: characters })
      : t('rich-editor.counts-characters', '{{ count }} characters', { count: characters }),
    readingTime(stats, language, t),
  ].join(' · ');
}

interface CountsFooterProps {
  counts: EditorCounts;
  translate: EditorTranslate;
}

/**
 * The foot of a note's frame with a mouse, inside it (editor.scss makes
 * room there): its words, characters and reading time. They follow the
 * counts as they are shown, at most COUNTS_DELAY_MS behind the text, numbers
 * written as the editor's language writes them. The line is quiet for a
 * screen reader, which reads it on demand: it is not a live region.
 */
export function CountsFooter({ counts, translate: t }: CountsFooterProps) {
  const stats = useSyncExternalStore(counts.subscribe, counts.get);
  const language = textLanguage(useEditorHost().i18n?.locale());

  return (
    <div className="zre-counts">
      <p className="zre-counts__line">{statusLine(stats, language, t)}</p>
    </div>
  );
}
