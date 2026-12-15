const PREFIX = 'zdoc-lang-';

/** The read view's code blocks that carry a language: what the highlighter looks for. */
export const TAGGED_CODE = `code[class*="${PREFIX}"]`;

/**
 * A stored language as a class-name slug: lower case, `+` as `p` and `#`
 * as `s` ("c++" is `cpp`, "c#" is `cs`), anything else outside [a-z0-9-] as
 * `_`. The editor and the read view both look a language up by it, so they
 * agree on which code is highlighted.
 */
export function languageSlug(language: string): string {
  return language
    .toLowerCase()
    .replace(/\+/g, 'p')
    .replace(/#/g, 's')
    .replace(/[^a-z0-9-]/g, '_');
}

/**
 * The class the read view tags a code block's `<code>` with: its language
 * as a slug; null for Plain. The read view's markup is made to pass a strict
 * sanitizer, which keeps classes but no data-* attribute (Angular's, for
 * one), so the highlighter (a lazy chunk) reads the language back from the
 * class.
 */
export function codeLanguageClass(language: unknown): string | null {
  return typeof language === 'string' && language.trim() ? PREFIX + languageSlug(language.trim()) : null;
}

/** The language slug a tagged `<code>` carries; null when it has none. */
export function codeLanguageSlugOf(code: Element): string | null {
  const tag = Array.from(code.classList).find((name) => name.startsWith(PREFIX));

  return tag ? tag.slice(PREFIX.length) : null;
}
