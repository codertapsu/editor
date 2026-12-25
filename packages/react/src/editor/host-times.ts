import { textLanguage } from '@codertapsu/editor-render';

/** A moment the host tells (ISO 8601, or epoch milliseconds): when a version was kept, a comment written; null when that is no date. */
export function historyTime(at: unknown): Date | null {
  const date = typeof at === 'string' || typeof at === 'number' ? new Date(at) : null;

  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/**
 * The locale dates are written in: the reader's (EditorI18n.locale) where the
 * editor speaks its language, so "en-GB" keeps its day before its month and
 * "vi-VN" its own way; else the language the editor speaks, so that a date
 * reads in the language of the words around it.
 */
export function dateLocale(locale: string | null | undefined): string {
  const language = textLanguage(locale);
  const tag = locale?.trim().replace(/_/g, '-') ?? '';
  if (tag.toLowerCase().split('-')[0] !== language) {
    return language;
  }
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(tag).length > 0 ? tag : language;
  } catch {
    // Not a locale at all ("en-"): the language alone.
    return language;
  }
}
