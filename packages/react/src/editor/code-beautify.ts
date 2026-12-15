/**
 * Beautify with Prettier (the `./prettier` entry's formatter): a code block
 * formatted by Prettier, for the languages Prettier formats well, the set
 * Yoopta's code block offered: JavaScript, JSX, TypeScript, TSX, JSON, CSS,
 * SCSS, Less, HTML, YAML and Markdown. Nothing else gets the button.
 *
 * Prettier and its plugins load on the press, per language, as Yoopta's
 * code block loaded them: this loader and its options are adapted from
 * Yoopta-Editor's code plugin (MIT; see NOTICE). Prettier is an optional
 * peer, so only the `./prettier` entry may import this module: the editor's
 * other entries reach no Prettier import, and build without it.
 */
import type { CodeFormatResult } from '../models/code-format-result.model.js';

/** Prettier's parser for each language a code block may store, of those it formats. */
const PARSERS: Readonly<Record<string, string>> = {
  javascript: 'babel',
  jsx: 'babel',
  typescript: 'typescript',
  tsx: 'typescript',
  json: 'json',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  yaml: 'yaml',
  markdown: 'markdown',
};

type Plugins = () => Promise<unknown[]>;

/** A plugin module's plugin: its default export where a bundler wraps it, else the module itself (CommonJS). */
const pluginOf = (module: object): unknown => ('default' in module && module.default) || module;

const load = (...modules: Promise<object>[]): Promise<unknown[]> =>
  Promise.all(modules).then((loaded) => loaded.map(pluginOf));

const babel: Plugins = () => load(import('prettier/plugins/babel'), import('prettier/plugins/estree'));
const typescript: Plugins = () => load(import('prettier/plugins/typescript'), import('prettier/plugins/estree'));
const postcss: Plugins = () => load(import('prettier/plugins/postcss'));

/** The plugins each parser needs; HTML's also format the styles and scripts inside it. */
const PLUGINS: Readonly<Record<string, Plugins>> = {
  babel,
  json: babel,
  typescript,
  css: postcss,
  scss: postcss,
  less: postcss,
  html: () =>
    load(
      import('prettier/plugins/html'),
      import('prettier/plugins/postcss'),
      import('prettier/plugins/babel'),
      import('prettier/plugins/estree'),
    ),
  yaml: () => load(import('prettier/plugins/yaml')),
  markdown: () => load(import('prettier/plugins/markdown')),
};

const parserFor = (language: unknown): string | undefined =>
  typeof language === 'string' ? PARSERS[language.toLowerCase()] : undefined;

/** Longer code is refused: Prettier runs on the page's own thread, and would freeze it. */
export const MAX_BEAUTIFY_LENGTH = 20_000;

/** Whether a code block in this language gets Beautify. */
export function canBeautify(language: unknown): boolean {
  return parserFor(language) !== undefined;
}

/**
 * The code formatted (two spaces, single quotes, 80 columns, as Yoopta did),
 * without the newline Prettier ends with. Or why not: a language Beautify
 * does not take, code over MAX_BEAUTIFY_LENGTH, Prettier failing to load
 * (offline), or code it cannot parse.
 */
export async function beautify(code: string, language: unknown): Promise<CodeFormatResult> {
  const parser = parserFor(language);
  const plugins = parser ? PLUGINS[parser] : undefined;
  if (!parser || !plugins) {
    return { failed: 'unsupported' };
  }
  if (code.length > MAX_BEAUTIFY_LENGTH) {
    return { failed: 'too-long' };
  }
  let prettier: typeof import('prettier/standalone');
  let loaded: unknown[];
  try {
    [prettier, loaded] = await Promise.all([import('prettier/standalone'), plugins()]);
  } catch {
    return { failed: 'unavailable' };
  }
  try {
    const formatted = await prettier.format(code, {
      parser,
      plugins: loaded as never[],
      printWidth: 80,
      tabWidth: 2,
      useTabs: false,
      semi: true,
      singleQuote: true,
      trailingComma: 'es5',
    });

    return { code: formatted.endsWith('\n') ? formatted.slice(0, -1) : formatted };
  } catch {
    return { failed: 'unparsable' };
  }
}
