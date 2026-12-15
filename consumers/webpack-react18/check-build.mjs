// What the build must hold: the read view's compiled styles, and the editor's
// Sass drawn in the app's layer under the host the app set, not the default one.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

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

console.log(`build: ${files.length} files, ${Math.round(css.length / 1024)} KB of CSS`);
