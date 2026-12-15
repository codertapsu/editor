// Redraws the icons from the Material Symbols font, as SVG paths.
//
//   pnpm run icons [--editor NAME ...] [--read-view NAME ...] [--drop NAME ...] [--font FILE]
//
// For the names already in them, plus those given and less those dropped, it writes, laid out by Prettier:
//   - packages/react/src/icons/icon-paths.ts: the editor's icons (ICON_PATHS);
//   - packages/render/scss/_icon-masks.scss: the read view's, as SVG data URIs;
// and it copies the font's copyright line (name ID 0) and package version into the NOTICE files.
//
// The outlines are the font's own at its default instance (FILL 0, wght 400, GRAD 0, opsz 24), in its
// units (an em of 960): an icon's box is viewBox 0 -960 960 960. A name is found through the font's
// ligatures (GSUB), as a browser finds it. Each output records the font file, its version and its
// SHA-256. Run it when an icon is added or dropped; CI runs it too, and fails if anything changes.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as prettier from 'prettier';

import { svgPath } from './icons/outline.mjs';
import { bestCmap, debugName, ligatureNames } from './icons/sfnt.mjs';
import { readGlyphs, readHorizontalMetrics, readWoff2 } from './icons/woff2.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EDITOR_OUT = join(ROOT, 'packages/react/src/icons/icon-paths.ts');
const READ_VIEW_OUT = join(ROOT, 'packages/render/scss/_icon-masks.scss');
const NOTICES = ['NOTICE', 'packages/render/NOTICE', 'packages/react/NOTICE'].map((file) => join(ROOT, file));
const VIEW_BOX = '0 -960 960 960';

function parseArguments(argv) {
  const lists = { '--editor': [], '--read-view': [], '--drop': [] };
  let font = join(ROOT, 'node_modules/material-symbols/material-symbols-outlined.woff2');
  let list = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--font' && i + 1 < argv.length) {
      font = resolve(argv[++i]);
      list = null;
    } else if (argv[i] in lists) {
      list = lists[argv[i]];
    } else if (list && !argv[i].startsWith('-')) {
      list.push(argv[i]);
    } else {
      throw new Error(`unexpected argument ${argv[i]}: see the usage at the top of scripts/icons.mjs`);
    }
  }
  return { font, editor: lists['--editor'], readView: lists['--read-view'], drop: lists['--drop'] };
}

const namesIn = (file, pattern) =>
  existsSync(file) ? [...readFileSync(file, 'utf8').matchAll(pattern)].map((match) => match[1]) : [];

/** The npm package the font file comes in, with its version, where it comes in one. */
function packageOf(font) {
  const manifest = join(dirname(font), 'package.json');
  if (!existsSync(manifest)) {
    return 'a font file';
  }
  const { version } = JSON.parse(readFileSync(manifest, 'utf8'));
  return `npm ${basename(dirname(font))}${version ? ` ${version}` : ''}`;
}

/** A table by tag, as stored: the tables read here are never transformed. */
function table(tables, tag) {
  const found = tables.get(tag);
  if (!found || found.transformed) {
    throw new Error(`font: no plain ${tag} table`);
  }
  return found.data;
}

function readFont(file) {
  const bytes = readFileSync(file);
  const tables = readWoff2(bytes);
  const glyphs = readGlyphs(tables.get('glyf'));
  const metrics = readHorizontalMetrics(tables, glyphs);
  const byName = ligatureNames(table(tables, 'GSUB'), bestCmap(table(tables, 'cmap')));
  const names = table(tables, 'name');
  return {
    file,
    digest: createHash('sha256').update(bytes).digest('hex'),
    copyright: debugName(names, 0).replaceAll('  ', ' '),
    version: debugName(names, 5),
    outline(name) {
      const index = byName.get(name);
      if (index === undefined) {
        throw new Error(`no icon named '${name}' in the font`);
      }
      const { advance, lsb } = metrics[index];
      if (advance !== 960) {
        throw new Error(`${name}: advance ${advance}, not one em (960)`);
      }
      const glyph = glyphs[index];
      // As fontTools: moved by hmtx's bearing less the glyph's own xMin, where it has outlines.
      return svgPath(glyph, glyph.contours.length ? lsb - glyph.xMin : 0);
    },
  };
}

function notice(font, packageName) {
  const lines = [
    'Material Symbols Outlined, by Google: the outlines of the icons named below, from the font file',
    `${basename(font.file)} (${packageOf(font.file)}), ${font.version}, SHA-256 ${font.digest}.`,
    `Changed: each outline turned into SVG path data, in the box ${VIEW_BOX}.`,
    `${font.copyright} Licensed under the Apache License, Version 2.0: see`,
    `LICENSE.Apache-2.0 in ${packageName}, or https://www.apache.org/licenses/LICENSE-2.0.`,
    '@license Apache-2.0',
  ];
  return `/*!\n${lines.map((line) => ` * ${line}\n`).join('')} */\n// Written by scripts/icons.mjs from that font: do not edit by hand.\n`;
}

function dataUri(d) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${VIEW_BOX}'><path d='${d}'/></svg>`;
  const escaped = svg.replaceAll('%', '%25').replaceAll('<', '%3C').replaceAll('>', '%3E').replaceAll('#', '%23');
  return `url("data:image/svg+xml,${escaped}")`;
}

async function writeFormatted(file, source) {
  writeFileSync(file, await prettier.format(source, { ...(await prettier.resolveConfig(file)), filepath: file }));
}

// Replaces the one match of `pattern` (global) in `text`, or fails: the NOTICE files keep these lines.
function replaceOnce(text, pattern, replacement, file) {
  const count = [...text.matchAll(pattern)].length;
  if (count !== 1) {
    throw new Error(`${file}: expected one line matching ${pattern}, found ${count}`);
  }
  return text.replace(pattern, replacement);
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const drop = new Set(args.drop);
  const editor = [...new Set([...namesIn(EDITOR_OUT, /^ {2}([a-z0-9_]+):/gm), ...args.editor])]
    .filter((name) => !drop.has(name))
    .sort();
  const readView = [
    ...new Set([
      ...namesIn(READ_VIEW_OUT, /^\$([a-z0-9-]+):/gm).map((name) => name.replaceAll('-', '_')),
      ...args.readView,
    ]),
  ]
    .filter((name) => !drop.has(name))
    .sort();

  const font = readFont(args.font);
  await writeFormatted(
    EDITOR_OUT,
    `${notice(font, '@codertapsu/editor-react')}
/** Every icon's box: the font's em (960 units), its baseline at the bottom. */
export const ICON_VIEW_BOX = '${VIEW_BOX}';

/** The editor's icons by their Material Symbols name: each one's outline, an SVG path in ICON_VIEW_BOX. */
export const ICON_PATHS = {
${editor.map((name) => `  ${name}: '${font.outline(name)}',\n`).join('')}} as const;
`,
  );
  await writeFormatted(
    READ_VIEW_OUT,
    `${notice(font, '@codertapsu/editor-render')}
// The read view's icons by their Material Symbols name, as masks: each one's outline in an SVG
// of the box ${VIEW_BOX} (content.scss draws them).
${readView.map((name) => `$${name.replaceAll('_', '-')}: ${dataUri(font.outline(name))};\n`).join('')}`,
  );

  for (const file of NOTICES) {
    const text = readFileSync(file, 'utf8');
    const copyright = /^( +)Copyright \d{4}(?:-\d{4})? Google LLC\..*$/gm;
    let updated = replaceOnce(text, copyright, (_, indent) => indent + font.copyright, file);
    updated = replaceOnce(updated, /\(npm material-symbols [^)]*\)/g, () => `(${packageOf(font.file)})`, file);
    if (updated !== text) {
      writeFileSync(file, updated);
    }
  }
  console.error(
    `${editor.length} editor icons, ${readView.length} read view icons, from ${basename(font.file)} (${font.digest.slice(0, 16)}…)`,
  );
}

await main();
