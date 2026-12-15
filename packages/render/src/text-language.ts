import type { TextLanguage } from './models/text-language.model.js';

/**
 * The language the editor and the read view say their own words in, for the
 * reader's locale ("vi", "vi-VN", "en-US"): Vietnamese for Vietnamese, and
 * English for any other or none, as the app falls back to English.
 */
export function textLanguage(locale: string | null | undefined): TextLanguage {
  return locale?.trim().toLowerCase().split(/[-_]/)[0] === 'vi' ? 'vi' : 'en';
}
