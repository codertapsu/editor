import { useCallback, useEffect, useState } from 'react';

import type { RichContentTexts } from '@codertapsu/editor-render';
import type { TextLanguage } from '@codertapsu/editor-render';
import { ENGLISH_TEXTS, RICH_CONTENT_TEXT_KEYS, VIETNAMESE_TEXTS } from '@codertapsu/editor-render';
import { textLanguage } from '@codertapsu/editor-render';

import { useEditorHost } from './editor-host.js';
import { EN } from './i18n/en.js';
import { VI } from './i18n/vi.js';

export type EditorTranslate = (
  key: string,
  fallback: string,
  params?: Record<string, string | number | boolean>,
) => string;

/** Fills `{{ name }}` placeholders, as ngx-translate does; unknown names stay as written. */
export function interpolate(text: string, params: Record<string, string | number | boolean>): string {
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

/** The read view's words by key: the editor says some of them too (contents, tabs, slides, to-dos). */
function byKey(texts: RichContentTexts): [string, string][] {
  return (Object.keys(RICH_CONTENT_TEXT_KEYS) as (keyof RichContentTexts)[]).map((name) => [
    RICH_CONTENT_TEXT_KEYS[name][0],
    texts[name],
  ]);
}

/** The editor's own words in each language: its catalogs' (i18n/) and the read view's. */
const WORDS: Readonly<Record<TextLanguage, ReadonlyMap<string, string>>> = {
  en: new Map([...Object.entries(EN), ...byKey(ENGLISH_TEXTS)]),
  vi: new Map([...Object.entries(VI), ...byKey(VIETNAMESE_TEXTS)]),
};

/** The editor's word for `key` in a language, else in English, else undefined. */
export function editorWord(language: TextLanguage, key: string): string | undefined {
  return WORDS[language].get(key) ?? WORDS.en.get(key);
}

/**
 * The editor's translator, from its own catalogs, in the language the host
 * gives (EditorHostProvider): Vietnamese for "vi", English for any other or
 * without a host. A new function only when the language changes, so a
 * component holding it re-renders then. A key the catalogs lack shows the
 * English written beside it, its placeholders filled in too: a missing key
 * never shows `{{ rows }}`.
 */
export function useEditorI18n(): EditorTranslate {
  const { i18n } = useEditorHost();
  const [language, setLanguage] = useState<TextLanguage>(() => textLanguage(i18n?.locale()));

  useEffect(() => {
    const update = () => setLanguage(textLanguage(i18n?.locale()));
    // The language may have changed between the first render and now.
    update();

    return i18n?.subscribe(update);
  }, [i18n]);

  return useCallback<EditorTranslate>(
    (key, fallback, params) => {
      const text = editorWord(language, key) ?? fallback;

      return params ? interpolate(text, params) : text;
    },
    [language],
  );
}
