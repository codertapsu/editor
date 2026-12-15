import { colorTheme, editorLanguage, onSettingsChange, setColorTheme, setEditorLanguage } from './settings';

/**
 * Wires the header every page shares: the language and theme it sets, and links to the other pages that
 * keep both.
 */
export function wireChrome(): void {
  const languages = document.getElementById('pg-language') as HTMLSelectElement;
  const themes = document.getElementById('pg-theme') as HTMLSelectElement;
  const links = document.querySelectorAll<HTMLAnchorElement>('.pg-nav a');

  for (const link of links) {
    if (link.dataset['page'] === document.body.dataset['page']) {
      link.setAttribute('aria-current', 'page');
    }
  }

  const show = (): void => {
    languages.value = editorLanguage();
    themes.value = colorTheme();
    document.documentElement.dataset['theme'] = colorTheme();
    const search = new URLSearchParams({ lang: editorLanguage(), theme: colorTheme() }).toString();
    for (const link of links) {
      link.search = search;
    }
  };

  languages.addEventListener('change', () => setEditorLanguage(languages.value));
  themes.addEventListener('change', () => setColorTheme(themes.value));
  onSettingsChange(show);
  show();
}
