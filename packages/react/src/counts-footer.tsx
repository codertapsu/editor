import type { TextStats } from '@codertapsu/editor-core';
import { textLanguage } from '@codertapsu/editor-render';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useEditorHost } from './editor-host.js';
import type { EditorCounts } from './models/editor-counts.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

/** The limit's counter shows once the text reaches this share of the limit. */
export const NEAR_LIMIT = 0.8;

/** Where the text stands against a limit: under NEAR_LIMIT of it, from there up to it, or over it. */
type LimitLevel = 'under' | 'near' | 'over';

const levelOf = (characters: number, limit: number): LimitLevel =>
  characters > limit ? 'over' : characters >= limit * NEAR_LIMIT ? 'near' : 'under';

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
  /** The status line, words, characters and reading time: a note's, with a mouse. */
  line: boolean;
  /** The soft limit on characters (RichEditorProps.characterLimit), a positive number; null for none. */
  limit: number | null;
  translate: EditorTranslate;
}

/**
 * The foot of the editor's frame, inside it (editor.scss makes room there
 * while it shows something): the status line, and the limit's counter at
 * its end. Mounted only with one of them to show (useCounts), and the
 * counts are followed only while it is. Both follow the counts as they are
 * shown, at most COUNTS_DELAY_MS behind the text, numbers written as the
 * editor's language writes them.
 *
 * The status line is quiet for a screen reader, which reads it on demand;
 * it is not a live region. The counter shows once the text reaches
 * NEAR_LIMIT of the limit, "1,950/2,000", and over the limit says how far
 * over, "−35", in the error colour; a screen reader reads both in words,
 * "1,950 of 2,000 characters". The limit is soft: nothing is cut or
 * blocked, the host decides what follows (its Send button, say).
 *
 * A live region, there from the start so that its changes are heard,
 * speaks only when this person's edit takes the text across a threshold
 * (EditorCounts.byEdit): the counter in words, or how far over the limit
 * the text went. Never on each character, and never for a document that
 * comes in, such as the host's value or a draft coming back as the editor
 * opens, nor for another person's change: those move the threshold it
 * speaks from, and say nothing.
 */
export function CountsFooter({ counts, line, limit, translate: t }: CountsFooterProps) {
  const stats = useSyncExternalStore(counts.subscribe, counts.get);
  const language = textLanguage(useEditorHost().i18n?.locale());
  const level = limit === null ? null : levelOf(stats.characters, limit);
  const counter = limit === null ? '' : `${formatCount(stats.characters, language)}/${formatCount(limit, language)}`;
  const counterWords =
    limit === null
      ? ''
      : t('rich-editor.limit-count', '{{ count }} of {{ limit }} characters', {
          count: formatCount(stats.characters, language),
          limit: formatCount(limit, language),
        });
  const over = limit === null ? 0 : stats.characters - limit;
  const overWords =
    over === 1
      ? t('rich-editor.limit-over-one', '{{ count }} character over the limit', { count: formatCount(over, language) })
      : t('rich-editor.limit-over', '{{ count }} characters over the limit', { count: formatCount(over, language) });

  const [said, setSaid] = useState('');
  const crossed = useRef(level);
  useEffect(() => {
    if (crossed.current === level) {
      return;
    }
    crossed.current = level;
    // Not this person's doing: the threshold moves, and what was said last goes.
    if (!counts.byEdit()) {
      setSaid('');
    } else {
      setSaid(level === 'over' ? overWords : level === null ? '' : counterWords);
    }
  }, [counts, level, overWords, counterWords]);

  const shown = line || level === 'near' || level === 'over';

  return (
    <div className={shown ? 'zre-counts zre-counts--shown' : 'zre-counts'}>
      {line && <p className="zre-counts__line">{statusLine(stats, language, t)}</p>}
      {level === 'near' && (
        <span className="zre-counts__limit">
          <span aria-hidden="true">{counter}</span>
          <span className="zre-visually-hidden">{counterWords}</span>
        </span>
      )}
      {level === 'over' && (
        <span className="zre-counts__limit zre-counts__limit--over">
          <span aria-hidden="true">{`\u2212${formatCount(over, language)}`}</span>
          <span className="zre-visually-hidden">{overWords}</span>
        </span>
      )}
      {limit !== null && (
        <span className="zre-visually-hidden" aria-live="polite" aria-atomic="true">
          {said}
        </span>
      )}
    </div>
  );
}
