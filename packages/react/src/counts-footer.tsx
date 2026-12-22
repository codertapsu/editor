import type { TextStats } from '@codertapsu/editor-core';
import { textLanguage } from '@codertapsu/editor-render';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useEditorHost } from './editor-host.js';
import { keepFocus } from './mobile/dock-button.js';
import type { EditorCounts } from './models/editor-counts.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

type LineCode = typeof import('./counts-line.js');
type LimitCode = typeof import('./counts-limit.js');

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

/**
 * The limit's counter's code (counts-limit.tsx): a chunk of its own, as most
 * text never nears its limit, loaded once the text reaches LOAD_LIMIT of it.
 * One promise for every editor on the page, forgotten if it fails, so that
 * the next threshold the text crosses asks for it again.
 */
let limitCode: Promise<LimitCode> | null = null;
let limitLoaded: LimitCode | null = null;
function loadLimit(): Promise<LimitCode> {
  limitCode ??= import(/* webpackChunkName: "editor-counts-limit" */ './counts-limit.js').then(
    (module) => (limitLoaded = module),
    (error: unknown) => {
      limitCode = null;
      throw error;
    },
  );

  return limitCode;
}

/** The limit's counter shows once the text reaches this share of the limit. */
export const NEAR_LIMIT = 0.8;

/**
 * The counter's code loads once the text reaches this share of the limit: a
 * few more words before the counter shows, time enough for it to come.
 */
export const LOAD_LIMIT = 0.6;

/**
 * How long the live region keeps what it said of a crossing: long enough to
 * be read after the pause a polite region waits for, and short enough that
 * someone who browses the page later never finds the words of an old
 * crossing ("5 characters over the limit") beside the counter as it is now
 * ("−25").
 */
export const SAID_FOR_MS = 5000;

/** Where the text stands against a limit: under NEAR_LIMIT of it, from there up to it, or over it. */
export type LimitLevel = 'under' | 'near' | 'over';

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
 * counter (LimitCounter) at its end. Mounted only with one of them to show
 * (useCounts). The code of each loads as it is needed: the line's as the
 * note opens, its row taken from the start, so that the frame keeps its
 * size as the line comes; the counter's once the text reaches LOAD_LIMIT of
 * the limit, as the editor opens (a draft that comes back near the limit,
 * too) or as the text grows, its row taken from NEAR_LIMIT on. A row whose
 * code cannot load goes again. What decides all that, the characters
 * against the limit, is here, with the live region the counter speaks in.
 * The counts are followed only while the line shows them or there is a
 * limit, at most COUNTS_DELAY_MS behind the text.
 *
 * The live region, there from the start so that its changes are heard,
 * speaks only when this person's edit takes the text across a threshold
 * (EditorCounts.byEdit): the counter in words, or how far over the limit
 * the text went, said as the counter's code comes if it was not in yet.
 * Never on each character, and never for a document that comes in, such as
 * the host's value or a draft coming back as the editor opens, nor for
 * another person's change: those move the threshold it speaks from, and say
 * nothing. What it said goes again SAID_FOR_MS later. The limit is soft:
 * nothing is cut or blocked, the host decides what follows (its Send
 * button, say).
 *
 * A press on the foot never takes focus from the text, as a press on the
 * dock's buttons never does (keepFocus): it sits right under the last line,
 * where a finger or the mouse goes to put the caret at the end, and a press
 * there would blur the editor, and on a phone send the keyboard and the dock
 * away. The caret stays where it was.
 */
export function CountsFooter({ counts, line, limit, translate: t }: CountsFooterProps) {
  const language = textLanguage(useEditorHost().i18n?.locale());
  // A chunk came in: drawn again, with it.
  const [, arrived] = useState(0);
  const [lineFailed, setLineFailed] = useState(false);
  const [limitFailed, setLimitFailed] = useState(false);
  const Line = line ? lineLoaded?.CountsLine : undefined;
  const following = limit !== null || Line !== undefined;
  const stats = useSyncExternalStore<TextStats | null>(
    following ? counts.subscribe : unfollowed,
    following ? counts.get : uncounted,
  );
  const level = limit === null || stats === null ? null : levelOf(stats.characters, limit);
  const nearing = limit !== null && stats !== null && stats.characters >= limit * LOAD_LIMIT;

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

  useEffect(() => {
    if (!nearing || limitLoaded) {
      return undefined;
    }
    let live = true;
    setLimitFailed(false);
    loadLimit().then(
      () => live && arrived((count) => count + 1),
      // Not loaded: the row the counter took goes, and the next threshold the text crosses asks again.
      () => live && setLimitFailed(true),
    );

    return () => {
      live = false;
    };
  }, [nearing, level]);

  // The threshold this person's edit took the text across last, and the characters then: said in words.
  const [crossing, setCrossing] = useState<{ level: LimitLevel; characters: number } | null>(null);
  const crossed = useRef(level);
  useEffect(() => {
    if (crossed.current === level) {
      return;
    }
    crossed.current = level;
    // Not this person's doing: the threshold moves, and what was said last goes.
    setCrossing(level !== null && stats !== null && counts.byEdit() ? { level, characters: stats.characters } : null);
  }, [counts, level, stats]);

  const Counter = limitLoaded?.LimitCounter;
  const said =
    crossing && limit !== null && limitLoaded
      ? limitLoaded.limitWords(crossing.level, crossing.characters, limit, language, t)
      : '';
  // What was said goes SAID_FOR_MS later, so that the region never holds an
  // old crossing's words while the counter moves on. Not at once: a polite
  // message taken away before it is read may never be read. A crossing
  // meanwhile says its words in their place, and the wait starts again.
  useEffect(() => {
    if (said === '') {
      return undefined;
    }
    const timer = window.setTimeout(() => setCrossing(null), SAID_FOR_MS);

    return () => window.clearTimeout(timer);
  }, [said]);
  const shown =
    (line && (Line !== undefined || !lineFailed)) ||
    ((level === 'near' || level === 'over') && (Counter !== undefined || !limitFailed));

  return (
    <div className={shown ? 'zre-counts zre-counts--shown' : 'zre-counts'} {...keepFocus}>
      {Line && stats && <Line stats={stats} language={language} translate={t} />}
      {Counter && level && stats && limit !== null && (
        <Counter level={level} characters={stats.characters} limit={limit} language={language} translate={t} />
      )}
      {limit !== null && (
        <span className="zre-visually-hidden" aria-live="polite" aria-atomic="true">
          {said}
        </span>
      )}
    </div>
  );
}
