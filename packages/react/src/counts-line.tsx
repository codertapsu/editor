import type { TextStats } from '@codertapsu/editor-core';

import { formatCount, readingTime } from './counts-format.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

interface CountsLineProps {
  stats: TextStats;
  language: string;
  translate: EditorTranslate;
}

/**
 * A note's status line, with a mouse: "1,234 words · 7,890 characters · 7
 * min read", one word and one character said as one, the numbers written as
 * the editor's language writes them. Quiet for a screen reader, which reads
 * it on demand: it is not a live region. Its code is a chunk of its own,
 * which CountsFooter loads as the note opens, its row already taken.
 */
export function CountsLine({ stats, language, translate: t }: CountsLineProps) {
  const words = formatCount(stats.words, language);
  const characters = formatCount(stats.characters, language);

  return (
    <p className="zre-counts__line">
      {[
        stats.words === 1
          ? t('rich-editor.counts-word', '{{ count }} word', { count: words })
          : t('rich-editor.counts-words', '{{ count }} words', { count: words }),
        stats.characters === 1
          ? t('rich-editor.counts-character', '{{ count }} character', { count: characters })
          : t('rich-editor.counts-characters', '{{ count }} characters', { count: characters }),
        readingTime(stats, language, t),
      ].join(' · ')}
    </p>
  );
}
