/**
 * @vitest-environment node
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { CALLOUT_VARIANTS, PALETTE } from '@codertapsu/editor-core';

import type { RichContentTexts } from '@codertapsu/editor-render';
import { ENGLISH_TEXTS, RICH_CONTENT_TEXT_KEYS, VIETNAMESE_TEXTS } from '@codertapsu/editor-render';

import { EN } from './en.js';
import { VI } from './vi.js';

// The editor and the read view say their own words from their own catalogs:
// en.ts and vi.ts here, and the read view's in editor-render's
// rich-content-texts.ts. This keeps them whole: the same keys in both
// languages with the same placeholders, a word for every key the code asks
// for and none it never asks for, and beside each key the catalog's English.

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

const CATALOGS: Readonly<Record<'vi' | 'en', Readonly<Record<string, string>>>> = {
  en: { ...EN, ...byKey(ENGLISH_TEXTS) },
  vi: { ...VI, ...byKey(VIETNAMESE_TEXTS) },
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

/** Each of the editor's and the read view's own modules: not a spec or a catalog. */
function sources(): { file: string; text: string }[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });

  return ['react/src', 'render/src']
    .flatMap((folder) => walk(join(PACKAGES, folder)))
    .filter((path) => /\.(ts|tsx|html)$/.test(path) && !/\.spec\.tsx?$/.test(path))
    .filter((path) => !/[/\\]i18n[/\\](en|vi)\.ts$/.test(path))
    .map((path) => ({ file: relative(PACKAGES, path), text: readFileSync(path, 'utf8') }));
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
    const asked = new Set<string>();
    const unknownTemplates: string[] = [];
    for (const { file, text } of files) {
      for (const [, key] of text.matchAll(new RegExp(KEY, 'g'))) {
        asked.add(key ?? '');
      }
      for (const [, template] of text.matchAll(TEMPLATE)) {
        const values = TEMPLATES[template ?? ''];
        if (!values) {
          unknownTemplates.push(`${file}: ${template}`);
          continue;
        }
        for (const value of values) {
          asked.add((template ?? '').replace(/\$\{[^}]+\}/, value));
        }
      }
    }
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
