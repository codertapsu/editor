#!/usr/bin/env node
/**
 * Builds the package with tsc as ES modules, bundling nothing: every import of
 * editor-core, editor-render, Tiptap, React and Yjs stays external, so the app
 * keeps a single copy of each, and its bundler splits the lazy parts (emoji,
 * highlighting, code formatting, collaboration). Then compiles the editor's
 * stylesheet to dist/editor.css.
 */
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compile } from 'sass';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// This package's own TypeScript: the root's is ESLint's. It exports its package.json, not its command.
const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');

rmSync(join(root, 'dist'), { recursive: true, force: true });
execFileSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], { cwd: root, stdio: 'inherit' });

const { css } = compile(join(root, 'scss/editor.scss'), {
  style: 'expanded',
  // The read view's partials: palette, code colours, steps and contents.
  loadPaths: [join(root, 'node_modules')],
});
writeFileSync(join(root, 'dist/editor.css'), `${css}\n`);
