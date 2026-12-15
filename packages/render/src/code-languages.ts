import { languageSlug } from './code-language-class.js';

/** A language a code block can be set to, and how it is highlighted. */
export interface CodeLanguage {
  /** What a code block stores: the name Yoopta stored, so the Yoopta editor still highlights it. */
  id: string;
  label: string;
  /** The highlight.js grammar that draws it; null draws it plain. */
  grammar: string | null;
}

/**
 * The editor's code languages: the 28 Yoopta offered, by the names it stored, each
 * mapped to the highlight.js grammar that draws it. Plain is a code block
 * with no language. A language not listed here (pasted, or from elsewhere)
 * is kept as stored and drawn plain: nothing guesses.
 */
export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  { id: 'javascript', label: 'JavaScript', grammar: 'javascript' },
  { id: 'typescript', label: 'TypeScript', grammar: 'typescript' },
  { id: 'python', label: 'Python', grammar: 'python' },
  { id: 'html', label: 'HTML', grammar: 'xml' },
  { id: 'css', label: 'CSS', grammar: 'css' },
  { id: 'json', label: 'JSON', grammar: 'json' },
  { id: 'rust', label: 'Rust', grammar: 'rust' },
  { id: 'go', label: 'Go', grammar: 'go' },
  { id: 'bash', label: 'Bash', grammar: 'bash' },
  { id: 'shell', label: 'Shell', grammar: 'bash' },
  { id: 'c++', label: 'C++', grammar: 'cpp' },
  { id: 'c#', label: 'C#', grammar: 'csharp' },
  { id: 'java', label: 'Java', grammar: 'java' },
  { id: 'kotlin', label: 'Kotlin', grammar: 'kotlin' },
  { id: 'php', label: 'PHP', grammar: 'php' },
  { id: 'ruby', label: 'Ruby', grammar: 'ruby' },
  { id: 'scala', label: 'Scala', grammar: 'scala' },
  { id: 'swift', label: 'Swift', grammar: 'swift' },
  { id: 'sql', label: 'SQL', grammar: 'sql' },
  { id: 'scss', label: 'SCSS', grammar: 'scss' },
  { id: 'xml', label: 'XML', grammar: 'xml' },
  { id: 'yaml', label: 'YAML', grammar: 'yaml' },
  { id: 'docker', label: 'Docker', grammar: 'dockerfile' },
  { id: 'vue', label: 'Vue', grammar: 'xml' },
  { id: 'angular-html', label: 'Angular HTML', grammar: 'xml' },
  { id: 'dotenv', label: 'Dotenv', grammar: 'ini' },
  { id: 'zig', label: 'Zig', grammar: null },
  { id: 'zsh', label: 'Zsh', grammar: 'bash' },
];

const BY_SLUG = new Map(CODE_LANGUAGES.map((language) => [languageSlug(language.id), language]));

/**
 * A stored language's entry, found by its slug (languageSlug), as the read
 * view finds it: "C++" and "cpp" are both C++. Undefined for Plain (no
 * language) and for a language not listed here.
 */
export function codeLanguage(id: unknown): CodeLanguage | undefined {
  return typeof id === 'string' && id.trim() ? BY_SLUG.get(languageSlug(id.trim())) : undefined;
}

/** The entry a read-view class slug names (codeLanguageClass); undefined for one not listed here. */
export function codeLanguageBySlug(slug: string): CodeLanguage | undefined {
  return BY_SLUG.get(slug);
}
