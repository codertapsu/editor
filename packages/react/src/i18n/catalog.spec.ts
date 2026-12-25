/**
 * @vitest-environment node
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';

import { CALLOUT_VARIANTS, PALETTE } from '@codertapsu/editor-core';

import type { RichContentTexts } from '@codertapsu/editor-render';
import { ENGLISH_TEXTS, RICH_CONTENT_TEXT_KEYS, VIETNAMESE_TEXTS } from '@codertapsu/editor-render';

import { AI_VI } from './ai-vi.js';
import { DAYS_VI } from './days-vi.js';
import { EN } from './en.js';
import { COMMENTS_VI } from './comments-vi.js';
import { HISTORY_VI } from './history-vi.js';
import { OWN_TODOS_VI } from './own-todos-vi.js';
import { SHORTCUTS_VI } from './shortcuts-vi.js';
import { TEMPLATES_VI } from './templates-vi.js';
import { TODO_ACTIONS_VI } from './todo-actions-vi.js';
import { PICTURE_EDIT_VI } from './picture-edit-vi.js';
import { TRANSCRIBE_VI } from './transcribe-vi.js';
import { VI } from './vi.js';
import { VOICE_VI } from './voice-vi.js';

// The editor and the read view say their own words from their own catalogs:
// en.ts and vi.ts here, and the read view's in editor-render's
// rich-content-texts.ts. This keeps them whole: the same keys in both
// languages with the same placeholders, a word for every key the code asks
// for and none it never asks for, and beside each key the catalog's English.
//
// The Vietnamese is split as the code loads. vi.ts, in the first load, has
// every word the first load asks for; a chunk that loads later may bring the
// words only its own modules ask for, in a catalog of its own, which its
// entry module exports and the code that loads it adds to the editor's as it
// comes (addEditorWords). Which modules load when is read from their
// imports, as a bundler reads them.

/** The packages folder: the editor's sources are in react/src, the read view's in render/src. */
const PACKAGES = join(__dirname, '../../..');

/** The read view's words by key. */
const byKey = (texts: RichContentTexts): Record<string, string> =>
  Object.fromEntries(
    (Object.keys(RICH_CONTENT_TEXT_KEYS) as (keyof RichContentTexts)[]).map((name) => [
      RICH_CONTENT_TEXT_KEYS[name][0],
      texts[name],
    ]),
  );

/** A catalog a chunk brings: its words, and the chunk that brings them. */
interface ChunkCatalog {
  /** The module the chunk's import() loads, under react/src: it exports the table, which its loader adds. */
  entry: string;
  /** The catalog's module, under react/src, and the name it exports its table under. */
  catalog: string;
  table: string;
  words: Readonly<Record<string, string>>;
}

/** Each chunk's catalog, by the chunk entry that exports it: the code that loads the entry adds it. */
const CHUNK_CATALOGS: readonly ChunkCatalog[] = [
  // Version history's sheet, which use-version-history.ts loads.
  { entry: 'mobile/history-sheet.tsx', catalog: 'i18n/history-vi.ts', table: 'HISTORY_VI', words: HISTORY_VI },
  // The shortcuts and the typing tips, which use-shortcuts.ts loads.
  { entry: 'shortcuts-chunk.ts', catalog: 'i18n/shortcuts-vi.ts', table: 'SHORTCUTS_VI', words: SHORTCUTS_VI },
  // What runs a host's to-do action, which use-todo-actions.ts loads.
  {
    entry: 'editor/todo-actions.ts',
    catalog: 'i18n/todo-actions-vi.ts',
    table: 'TODO_ACTIONS_VI',
    words: TODO_ACTIONS_VI,
  },
  // What keeps a to-do in step with its task, which editor/chip-view.ts loads.
  { entry: 'editor/own-todos.ts', catalog: 'i18n/own-todos-vi.ts', table: 'OWN_TODOS_VI', words: OWN_TODOS_VI },
  // AI help's sheet, which use-ai.tsx loads.
  { entry: 'mobile/ai-sheet.tsx', catalog: 'i18n/ai-vi.ts', table: 'AI_VI', words: AI_VI },
  // The template sheet, which use-templates.tsx loads.
  { entry: 'mobile/template-sheet.tsx', catalog: 'i18n/templates-vi.ts', table: 'TEMPLATES_VI', words: TEMPLATES_VI },
  // The day sheet, with the search for a chip, which use-references.tsx loads.
  { entry: 'chip-flows.tsx', catalog: 'i18n/days-vi.ts', table: 'DAYS_VI', words: DAYS_VI },
  // What turns a recording into text, which use-speech-to-text.ts loads.
  { entry: 'editor/transcribe.ts', catalog: 'i18n/transcribe-vi.ts', table: 'TRANSCRIBE_VI', words: TRANSCRIBE_VI },
  {
    entry: 'mobile/picture-sheet.tsx',
    catalog: 'i18n/picture-edit-vi.ts',
    table: 'PICTURE_EDIT_VI',
    words: PICTURE_EDIT_VI,
  },
  // The comments on a note's passages, which use-comments.tsx loads, and comments.ts for a read view.
  { entry: 'comments-chunk.ts', catalog: 'i18n/comments-vi.ts', table: 'COMMENTS_VI', words: COMMENTS_VI },
  // The voice sheet, which use-voice-notes.tsx loads.
  { entry: 'mobile/voice-sheet.tsx', catalog: 'i18n/voice-vi.ts', table: 'VOICE_VI', words: VOICE_VI },
];

/** The Vietnamese catalogs, the first load's and each chunk's: between them, each key of en.ts once. */
const VIETNAMESE_CATALOGS: readonly Readonly<Record<string, string>>[] = [
  VI,
  ...CHUNK_CATALOGS.map(({ words }) => words),
];

const CATALOGS: Readonly<Record<'vi' | 'en', Readonly<Record<string, string>>>> = {
  en: { ...EN, ...byKey(ENGLISH_TEXTS) },
  vi: {
    ...Object.fromEntries(VIETNAMESE_CATALOGS.flatMap((words) => Object.entries(words))),
    ...byKey(VIETNAMESE_TEXTS),
  },
};

/** The keys the code builds from a value, each with the values it builds them from. */
const TEMPLATES: Readonly<Record<string, readonly string[]>> = {
  // keyboard-dock.tsx's ALIGNMENTS.
  'rich-editor.align-${value}': ['left', 'center', 'right', 'justify'],
  'rich-editor.callout-${value}': CALLOUT_VARIANTS,
  'rich-editor.color-${token}': PALETTE,
  'rich-editor.heading-${level}': ['1', '2', '3'],
  // divider-row.tsx: each line's key, for its short name.
  '${key}-short': ['solid', 'dashed', 'dotted', 'gradient'].map((line) => `rich-editor.divider-${line}`),
};

/**
 * The English each call that builds a key passes, by the key it builds:
 * the tables and the template that built-keys.spec.ts checks against the
 * catalog, since the editor ships no English of its own beside them.
 */
const BUILT_ENGLISH: Readonly<Record<string, string>> = {
  'rich-editor.align-${value}': 'label',
  'rich-editor.callout-${value}': 'VARIANTS[value].label',
  'rich-editor.color-${token}': 'NAMES[token]',
  'rich-editor.heading-${level}': '`Heading ${level}`',
  // divider-row.tsx's rows, whose short names SHORT checks.
  '${key}-short': 'short',
};

/**
 * Words for a live document's status, which the page around a collaborative
 * editor shows through useEditorI18n (its provider knows the state): no module
 * here asks for them.
 */
const FOR_THE_HOST = /^rich-editor\.collab-/;

/** References whose English is not a literal beside them, with where it is instead. */
const ENGLISH_ELSEWHERE: Readonly<Record<string, string>> = {
  'rich-editor.carousel-shape-auto-short': "carousel-row.tsx's short names, by shape",
};

const STRING = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|` + '`(?:[^`\\\\$]|\\\\.)*`';
const KEY = String.raw`['"\x60]((?:rich-editor|rich-content)\.[\w-]+)['"\x60]`;
/** A key and the English written beside it: in a call, a table row or a pair. */
const BESIDE = [
  new RegExp(String.raw`\b(?:t|translate|current)\(\s*${KEY}\s*,\s*(${STRING})`, 'g'),
  new RegExp(String.raw`\bkey:\s*${KEY},\s*(?:label|text):\s*(${STRING})`, 'g'),
  new RegExp(String.raw`\[\s*${KEY}\s*,\s*(${STRING})\s*\]`, 'g'),
];
/** A divider line's row: its key, its label, and its short name (the key's `-short`). */
const SHORT = new RegExp(String.raw`\bkey:\s*${KEY},\s*label:\s*(?:${STRING}),\s*short:\s*(${STRING})`, 'g');
const TEMPLATE = /\b(?:t|translate|current)\(\s*`([^`]*\$\{[^`]*)`\s*,\s*(`[^`]*`|[\w.[\]]+)/g;

const unquote = (literal: string): string => literal.slice(1, -1).replace(/\\(.)/g, '$1');
const placeholders = (text: string): string[] =>
  Array.from(text.matchAll(/\{\{\s*([^{}\s]+)\s*\}\}/g), ([, name]) => name ?? '').sort();

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

/** The editor's catalogs: every module in react/src/i18n but the specs. */
const CATALOG = /[/\\]react[/\\]src[/\\]i18n[/\\]/;

/** Each of the editor's and the read view's own modules: not a spec or a catalog. */
function sources(): { file: string; text: string }[] {
  return ['react/src', 'render/src']
    .flatMap((folder) => walk(join(PACKAGES, folder)))
    .filter((path) => /\.(ts|tsx|html)$/.test(path) && !/\.spec\.tsx?$/.test(path))
    .filter((path) => !CATALOG.test(path))
    .map((path) => ({ file: relative(PACKAGES, path), text: readFileSync(path, 'utf8') }));
}

/** The keys a module asks for: each written out, and each it builds from a value (TEMPLATES). */
function asksFor(text: string): string[] {
  const keys = Array.from(text.matchAll(new RegExp(KEY, 'g')), ([, key]) => key ?? '');
  for (const [, template = ''] of text.matchAll(TEMPLATE)) {
    keys.push(...(TEMPLATES[template] ?? []).map((value) => template.replace(/\$\{[^}]+\}/, value)));
  }

  return keys;
}

/** The editor's modules, the catalogs among them and the specs aside, each by its path under react/src. */
const REACT = join(PACKAGES, 'react/src');
const MODULES: ReadonlyMap<string, string> = new Map(
  walk(REACT)
    .filter((path) => /\.tsx?$/.test(path) && !/\.spec\.tsx?$/.test(path))
    .map((path) => [relative(REACT, path).split(sep).join('/'), readFileSync(path, 'utf8')]),
);

/** The package's entries, as package.json exports them, each by its source: ./dist/index.js is index.ts. */
const { exports: EXPORTS } = JSON.parse(readFileSync(join(PACKAGES, 'react/package.json'), 'utf8')) as {
  exports: Record<string, string | { default: string }>;
};
const ENTRIES: readonly string[] = Object.values(EXPORTS).flatMap((target) =>
  typeof target === 'string' ? [] : [target.default.replace(/^\.\/dist\//, '').replace(/\.js$/, '.ts')],
);

/** An entry of its own that an app loads when it needs it: a chunk, though no import() here loads it. */
const LATER_ENTRIES: readonly string[] = ['comments.ts'];

/** Each import or export from a specifier, `type` when it is erased; and a bare import. */
const STATICS =
  /(?:^|[\s;])(?:import|export)(\s+type)?\s[^'";]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[\s;])import\s*['"]([^'"]+)['"]/g;
/** Each import(), `typeof` when it only names a type. */
const DYNAMICS = /(typeof\s+)?\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?['"]([^'"]+)['"]/g;

/** The editor's module a relative specifier names from `from`: './x.js' is x.ts or x.tsx, as tsc builds it. */
function moduleOf(from: string, specifier: string): string {
  const base = posix.join(posix.dirname(from), specifier).replace(/\.js$/, '');
  return MODULES.has(`${base}.tsx`) ? `${base}.tsx` : `${base}.ts`;
}

/** The editor's modules `module` imports in the way `pattern` reads: none that only names a type. */
function importsOf(module: string, pattern: RegExp): string[] {
  return Array.from(MODULES.get(module)?.matchAll(pattern) ?? [], ([, erased, specifier, bare]) =>
    !erased && (specifier ?? bare ?? '').startsWith('.') ? [moduleOf(module, specifier ?? bare ?? '')] : [],
  ).flat();
}

/**
 * When the editor's modules load, as a bundler splits them: the first load
 * is what the entries reach by static imports alone, since an import()
 * starts a chunk, which an app loads only when it runs, and a type import
 * is erased. A chunk is what its import()'s module reaches the same way,
 * less the first load, which the app has by then.
 */
function loading(): { first: ReadonlySet<string>; chunks: ReadonlyMap<string, ReadonlySet<string>> } {
  const reach = (from: readonly string[], loaded: ReadonlySet<string>): Set<string> => {
    const found = new Set<string>();
    const visit = (module: string) => {
      if (!found.has(module) && !loaded.has(module)) {
        found.add(module);
        importsOf(module, STATICS).forEach(visit);
      }
    };
    from.forEach(visit);

    return found;
  };
  const first = reach(
    ENTRIES.filter((entry) => !LATER_ENTRIES.includes(entry)),
    new Set(),
  );
  const chunks = new Map(
    [...[...MODULES.keys()].flatMap((module) => importsOf(module, DYNAMICS)), ...LATER_ENTRIES]
      .filter((entry) => !first.has(entry))
      .map((entry) => [entry, reach([entry], first)] as const),
  );

  return { first, chunks };
}

describe("the editor's own words", () => {
  const files = sources();

  it('has the same keys in Vietnamese and English', () => {
    expect(Object.keys(CATALOGS.vi).sort()).toEqual(Object.keys(CATALOGS.en).sort());
  });

  it("keeps each word's placeholders, by name, in both languages", () => {
    const differ = Object.keys(CATALOGS.en).filter(
      (key) => placeholders(CATALOGS.en[key] ?? '').join() !== placeholders(CATALOGS.vi[key] ?? '').join(),
    );
    const unnamed = Object.values({ ...CATALOGS.en, ...CATALOGS.vi })
      .flatMap(placeholders)
      .filter((name) => !/^[\w-]+$/.test(name));

    expect({ differ, unnamed }).toEqual({ differ: [], unnamed: [] });
  });

  it('has a word for every key its code asks for, and none it never asks for', () => {
    const asked = new Set(files.flatMap(({ text }) => asksFor(text)));
    const unknownTemplates = files.flatMap(({ file, text }) =>
      Array.from(text.matchAll(TEMPLATE), ([, template = '']) => template)
        .filter((template) => !TEMPLATES[template])
        .map((template) => `${file}: ${template}`),
    );
    const catalog = Object.keys(CATALOGS.en);

    expect({
      unknownTemplates,
      missing: [...asked].filter((key) => !catalog.includes(key)).sort(),
      unasked: catalog.filter((key) => !asked.has(key) && !FOR_THE_HOST.test(key)).sort(),
    }).toEqual({ unknownTemplates: [], missing: [], unasked: [] });
  });

  it("writes beside each key the catalog's English", () => {
    const differ: string[] = [];
    let beside = 0;
    const elsewhere: string[] = [];
    for (const { file, text } of files) {
      const found = new Set<number>();
      for (const pattern of BESIDE) {
        for (const match of text.matchAll(pattern)) {
          const [whole, key = '', english = ''] = match;
          found.add((match.index ?? 0) + whole.indexOf(key));
          if (CATALOGS.en[key] !== unquote(english)) {
            differ.push(`${file}: ${key}`);
          }
        }
      }
      for (const [, key = '', english = ''] of text.matchAll(SHORT)) {
        if (CATALOGS.en[`${key}-short`] !== unquote(english)) {
          differ.push(`${file}: ${key}-short`);
        }
      }
      for (const match of text.matchAll(new RegExp(KEY, 'g'))) {
        const at = (match.index ?? 0) + 1;
        if (found.has(at)) {
          beside += 1;
        } else {
          elsewhere.push(match[1] ?? '');
        }
      }
    }

    expect(differ).toEqual([]);
    expect(elsewhere.sort()).toEqual(Object.keys(ENGLISH_ELSEWHERE).sort());
    // The check covers the code's keys, not a few of them.
    expect(beside).toBeGreaterThan(400);
  });

  it('passes with each key it builds the English of a table checked against the catalog', () => {
    const unchecked: string[] = [];
    let calls = 0;
    for (const { file, text } of files) {
      for (const [, template = '', english = ''] of text.matchAll(TEMPLATE)) {
        calls += 1;
        if (BUILT_ENGLISH[template] !== english) {
          unchecked.push(`${file}: ${template} with ${english}`);
        }
      }
    }

    expect(unchecked).toEqual([]);
    expect(calls).toBeGreaterThanOrEqual(Object.keys(BUILT_ENGLISH).length);
  });

  it('ships no English table: no module but the catalogs takes en.ts for its values', () => {
    const takes = /\bimport\s+(?!type\b)[^;]*?\bfrom\s*['"][^'"]*\/en(?:\.js)?['"]/;

    expect(files.filter(({ text }) => takes.test(text)).map(({ file }) => file)).toEqual([]);
  });
});

describe('the Vietnamese, split as the code loads', () => {
  const { first, chunks } = loading();
  /** The modules that ask for words, by their paths under react/src: every one but the catalogs. */
  const askers = [...MODULES].filter(([module]) => !module.startsWith('i18n/'));

  it('reads the first load from the entries, and each chunk from its import()', () => {
    // The graph covers the editor, not a few of its modules.
    expect(ENTRIES).toEqual(expect.arrayContaining(['index.ts', 'collab.ts', 'prettier.ts']));
    expect(first.has('rich-editor-root.tsx')).toBe(true);
    expect(first.has('i18n/vi.ts')).toBe(true);
    expect(chunks.get('mobile/history-sheet.tsx')?.has('editor/history-list.ts')).toBe(true);
    expect(chunks.get('shortcuts-chunk.ts')?.has('editor/shortcuts.ts')).toBe(true);
    expect(chunks.get('editor/todo-actions.ts')?.has('editor/todo-line.ts')).toBe(true);
    expect(chunks.get('mobile/ai-sheet.tsx')?.has('editor/ai-apply.ts')).toBe(true);
    expect(chunks.get('mobile/template-sheet.tsx')?.has('editor/templates.ts')).toBe(true);
  });

  it('has in the first load every word a module of the first load asks for, so none waits for a chunk', () => {
    const main = new Set([...Object.keys(VI), ...Object.keys(byKey(VIETNAMESE_TEXTS))]);
    const missing = askers
      .filter(([module]) => first.has(module))
      .flatMap(([module, text]) =>
        asksFor(text)
          .filter((key) => !main.has(key))
          .map((key) => `${module}: ${key}`),
      );
    // The host's words, which its page asks for through useEditorI18n whenever it likes.
    const host = Object.keys(EN).filter((key) => FOR_THE_HOST.test(key) && !main.has(key));

    expect({ missing, host }).toEqual({ missing: [], host: [] });
  });

  it("has each chunk's words asked for only by modules that load with them", () => {
    // A module loads with a chunk's words when it is in that chunk, and in no
    // chunk that loads without the chunk's entry, whose coming brings them.
    const withWords = (module: string, entry: string) =>
      Boolean(chunks.get(entry)?.has(module)) &&
      [...chunks.values()].every((loaded) => !loaded.has(module) || loaded.has(entry));
    const elsewhere = CHUNK_CATALOGS.flatMap(({ entry, words }) =>
      askers
        .filter(([module]) => !withWords(module, entry))
        .flatMap(([module, text]) =>
          asksFor(text)
            .filter((key) => Object.hasOwn(words, key))
            .map((key) => `${module}: ${key}`),
        ),
    );

    expect(elsewhere).toEqual([]);
  });

  it('has no word in two catalogs', () => {
    const keys = VIETNAMESE_CATALOGS.flatMap((words) => Object.keys(words));

    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });

  it("has in its catalogs together exactly en.ts's keys", () => {
    const keys = VIETNAMESE_CATALOGS.flatMap((words) => Object.keys(words));

    expect([...new Set(keys)].sort()).toEqual(Object.keys(EN).sort());
  });

  it("has each chunk's catalog exported by the chunk's entry, and added by each module that loads it", () => {
    // The words go by a value the app takes from the chunk: a bare import
    // that added them, or a call at the top of an entry that only re-exports,
    // would be dropped by a production build (addEditorWords in
    // rich-editor-i18n.ts says why); and a static import anywhere else would
    // put them in another load.
    const EXPORTED = /\bexport\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
    const wrong = CHUNK_CATALOGS.flatMap(({ entry, catalog, table }) => {
      const exported = Array.from((MODULES.get(entry) ?? '').matchAll(EXPORTED)).some(
        ([, names = '', specifier = '']) =>
          moduleOf(entry, specifier) === catalog && names.split(',').some((name) => name.trim() === table),
      );
      const adds = new RegExp(String.raw`\baddEditorWords\(\s*\w+\.${table}\s*\)`);
      const loaders = [...MODULES.keys()].filter((module) => importsOf(module, DYNAMICS).includes(entry));
      const importers = [...MODULES.keys()].filter((module) => importsOf(module, STATICS).includes(catalog));

      return [
        ...(chunks.has(entry) ? [] : [`${entry}: no chunk's import()`]),
        ...(exported ? [] : [`${entry}: no export of ${table} from ${catalog}`]),
        ...loaders
          .filter((module) => !adds.test(MODULES.get(module) ?? ''))
          .map((module) => `${module}: no addEditorWords(….${table})`),
        ...importers.filter((module) => module !== entry).map((module) => `${module} imports ${catalog}`),
      ];
    });

    expect(wrong).toEqual([]);
  });
});
