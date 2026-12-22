import type { TextStats } from '@codertapsu/editor-core';
import { textLanguage } from '@codertapsu/editor-render';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { formatCount } from './counts-format.js';
import { useEditorHost } from './editor-host.js';
import type { EditorCounts } from './models/editor-counts.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type LineCode = typeof import('./counts-line.js');

/**
 * The status line's code (counts-line.tsx): a chunk of its own, as only a
 * note with a mouse draws the line (on touch, Info in More options shows the
 * counts), loaded as such a note opens. One promise for every editor on the
 * page, forgotten if it fails, so that the next editor that draws the line
 * asks for it again; what has loaded is kept for the page. Named for
 * webpack, as the other tools' chunks are.
 */
let lineCode: Promise<LineCode> | null = null;
let lineLoaded: LineCode | null = null;
function loadLine(): Promise<LineCode> {
  lineCode ??= import(/* webpackChunkName: "editor-counts-line" */ './counts-line.js').then(
    (module) => (lineLoaded = module),
    (error: unknown) => {
      lineCode = null;
      throw error;
    },
  );

  return lineCode;
}

/** The limit's counter shows once the text reaches this share of the limit. */
export const NEAR_LIMIT = 0.8;

/** Where the text stands against a limit: under NEAR_LIMIT of it, from there up to it, or over it. */
type LimitLevel = 'under' | 'near' | 'over';

const levelOf = (characters: number, limit: number): LimitLevel =>
  characters > limit ? 'over' : characters >= limit * NEAR_LIMIT ? 'near' : 'under';

// Nothing shows the counts yet: nothing listens, and nothing is counted.
const unfollowed = () => () => undefined;
const uncounted = () => null;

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
 * while it shows something): the status line (CountsLine), and the limit's
 * counter at its end. Mounted only with one of them to show (useCounts).
 * The line's code loads as the note opens, its row taken from the start, so
 * that the frame keeps its size as the line comes. The counts are followed
 * only while the line shows them or there is a limit, at most
 * COUNTS_DELAY_MS behind the text, numbers written as the editor's language
 * writes them.
 *
 * The counter shows once the text reaches NEAR_LIMIT of the limit,
 * "1,950/2,000", and over the limit says how far over, "−35", in the error
 * colour; a screen reader reads both in words, "1,950 of 2,000 characters".
 * The limit is soft: nothing is cut or blocked, the host decides what
 * follows (its Send button, say).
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
  const language = textLanguage(useEditorHost().i18n?.locale());
  // The line's code came in: drawn again, with it.
  const [, arrived] = useState(0);
  const [lineFailed, setLineFailed] = useState(false);
  const Line = line ? lineLoaded?.CountsLine : undefined;
  const following = limit !== null || Line !== undefined;
  const stats = useSyncExternalStore<TextStats | null>(
    following ? counts.subscribe : unfollowed,
    following ? counts.get : uncounted,
  );
  const characters = stats?.characters ?? 0;
  const level = limit === null || stats === null ? null : levelOf(characters, limit);
  const counter = limit === null ? '' : `${formatCount(characters, language)}/${formatCount(limit, language)}`;
  const counterWords =
    limit === null
      ? ''
      : t('rich-editor.limit-count', '{{ count }} of {{ limit }} characters', {
          count: formatCount(characters, language),
          limit: formatCount(limit, language),
        });
  const over = limit === null ? 0 : characters - limit;
  const overWords =
    over === 1
      ? t('rich-editor.limit-over-one', '{{ count }} character over the limit', { count: formatCount(over, language) })
      : t('rich-editor.limit-over', '{{ count }} characters over the limit', { count: formatCount(over, language) });

  useEffect(() => {
    if (!line || lineLoaded) {
      return undefined;
    }
    let live = true;
    setLineFailed(false);
    loadLine().then(
      () => live && arrived((count) => count + 1),
      // Not loaded (offline, say): the row it took goes, and the next editor that draws the line asks again.
      () => live && setLineFailed(true),
    );

    return () => {
      live = false;
    };
  }, [line]);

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

  const shown = (line && (Line !== undefined || !lineFailed)) || level === 'near' || level === 'over';

  return (
    <div className={shown ? 'zre-counts zre-counts--shown' : 'zre-counts'}>
      {Line && stats && <Line stats={stats} language={language} translate={t} />}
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
