import type { LimitLevel } from './counts-footer.js';
import { formatCount } from './counts-format.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

/**
 * The counter in words, as a screen reader hears it: "1,950 of 2,000
 * characters" up to the limit, and over it how far over, "35 characters
 * over the limit".
 */
export function limitWords(
  level: LimitLevel,
  characters: number,
  limit: number,
  language: string,
  t: EditorTranslate,
): string {
  const over = characters - limit;
  if (level === 'over') {
    return over === 1
      ? t('rich-editor.limit-over-one', '{{ count }} character over the limit', { count: formatCount(over, language) })
      : t('rich-editor.limit-over', '{{ count }} characters over the limit', { count: formatCount(over, language) });
  }

  return t('rich-editor.limit-count', '{{ count }} of {{ limit }} characters', {
    count: formatCount(characters, language),
    limit: formatCount(limit, language),
  });
}

interface LimitCounterProps {
  level: LimitLevel;
  characters: number;
  limit: number;
  language: string;
  translate: EditorTranslate;
}

/**
 * A soft limit's counter, at the end of the frame's foot: from NEAR_LIMIT
 * of the limit "1,950/2,000", and over it how far over, "−35", in the error
 * colour; a screen reader reads both in words. Nothing under NEAR_LIMIT. Its
 * code is a chunk of its own, which CountsFooter loads once the text nears
 * the limit, so that it is in by the time it shows.
 */
export function LimitCounter({ level, characters, limit, language, translate: t }: LimitCounterProps) {
  if (level === 'under') {
    return null;
  }
  const over = level === 'over';

  return (
    <span className={over ? 'zre-counts__limit zre-counts__limit--over' : 'zre-counts__limit'}>
      <span aria-hidden="true">
        {over
          ? `\u2212${formatCount(characters - limit, language)}`
          : `${formatCount(characters, language)}/${formatCount(limit, language)}`}
      </span>
      <span className="zre-visually-hidden">{limitWords(level, characters, limit, language, t)}</span>
    </span>
  );
}
