// What the build must hold: the read view's compiled styles, and the editor's
// Sass drawn in the app's layer under the host the app set, not the default one.
// Prettier, an optional peer this app leaves out, is neither installed nor in
// the build: webpack fails on an import it cannot resolve, even a dynamic one,
// so the build itself shows that nothing this app uses reaches Prettier.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const files = readdirSync('dist');
const css = files
  .filter((file) => file.endsWith('.css'))
  .map((file) => readFileSync(`dist/${file}`, 'utf8'))
  .join('\n');

assert.match(css, /\.zdoc-view \.zdoc-list\b/, "content.css's rules");
assert.match(css, /@layer components\s*\{/, 'the layer the app loads the editor into');
assert.match(css, /\.my-editor\b/, 'the editor under $host');
assert.doesNotMatch(css, /\.zre-host\b/, 'no rule under the default host');
assert.ok(files.includes('main.js'), 'a script');

assert.equal(existsSync('node_modules/prettier'), false, 'no Prettier installed');
// A string Prettier's core keeps through minifying.
assert.ok(
  files.every(
    (file) => !file.endsWith('.js') || !readFileSync(`dist/${file}`, 'utf8').includes("Couldn't resolve parser"),
  ),
  'no Prettier in the build',
);

console.log(`build: ${files.length} files, ${Math.round(css.length / 1024)} KB of CSS`);
