#!/usr/bin/env node
/**
 * Builds the package twice with tsc, CommonJS and ESM, bundling nothing (every
 * editor-core, Tiptap and highlighter import stays external), then compiles the
 * read view's stylesheet to dist/content.css.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compile } from 'sass';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// This package's own TypeScript: the root's is ESLint's. It exports its package.json, not its command.
const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');

rmSync(join(root, 'dist'), { recursive: true, force: true });

for (const project of ['tsconfig.cjs.json', 'tsconfig.esm.json']) {
  execFileSync(process.execPath, [tsc, '-p', project], { cwd: root, stdio: 'inherit' });
}

// The package root declares no "type", so .js is CommonJS; mark each half.
for (const [dir, type] of [
  ['cjs', 'commonjs'],
  ['esm', 'module'],
]) {
  mkdirSync(join(root, 'dist', dir), { recursive: true });
  writeFileSync(join(root, 'dist', dir, 'package.json'), `${JSON.stringify({ type })}\n`);
}

const { css } = compile(join(root, 'scss/content.scss'), { style: 'expanded' });
writeFileSync(join(root, 'dist/content.css'), `${css}\n`);
