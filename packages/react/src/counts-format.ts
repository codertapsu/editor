import type { TextStats } from '@codertapsu/editor-core';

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
