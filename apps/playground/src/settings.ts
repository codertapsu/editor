export type Language = 'en' | 'vi';
type Theme = 'light' | 'dark';

const LANGUAGES: readonly Language[] = ['en', 'vi'];
const THEMES: readonly Theme[] = ['light', 'dark'];

/** A setting the page's address names, when it is one of `allowed`. */
export function param<T extends string>(name: string, allowed: readonly T[]): T | null {
  const value = new URLSearchParams(location.search).get(name);
  return allowed.find((option) => option === value) ?? null;
}

/** Keeps a setting in the page's address, so that a reload or a shared link keeps it too. */
export function rememberParam(name: string, value: string | null): void {
  const query = new URLSearchParams(location.search);
  if (value === null) {
    query.delete(name);
  } else {
    query.set(name, value);
  }
  const search = query.toString();
  history.replaceState(history.state, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
}

let language: Language = param('lang', LANGUAGES) ?? (navigator.language.toLowerCase().startsWith('vi') ? 'vi' : 'en');
let theme: Theme = param('theme', THEMES) ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const listeners = new Set<() => void>();

/** The editor's language: its own words, and the read view's. */
export const editorLanguage = (): Language => language;
export const colorTheme = (): Theme => theme;

/** Sets the editor's language, when `next` is one the playground offers. */
export function setEditorLanguage(next: string): void {
  const known = LANGUAGES.find((option) => option === next);
  if (known && known !== language) {
    language = known;
    rememberParam('lang', known);
    listeners.forEach((listener) => listener());
  }
}

/** Sets the theme, when `next` is one the playground offers. */
export function setColorTheme(next: string): void {
  const known = THEMES.find((option) => option === next);
  if (known && known !== theme) {
    theme = known;
    rememberParam('theme', known);
    listeners.forEach((listener) => listener());
  }
}

/** Calls `listener` after each change of language or theme; returns how to stop. */
export function onSettingsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
