// What the build must hold: the editor's compiled styles, and the read view's
// Sass drawn under the scope the app set, not the default one.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const assets = 'dist/assets';
const files = readdirSync(assets);
const css = files
  .filter((file) => file.endsWith('.css'))
  .map((file) => readFileSync(`${assets}/${file}`, 'utf8'))
  .join('\n');

assert.match(css, /\.zre__content\b/, "editor.css's rules");
assert.match(css, /\.my-content \.zdoc-list\b/, 'the read view under $scope');
assert.doesNotMatch(css, /\.zdoc-view\b/, 'no rule under the default scope');
assert.ok(
  files.some((file) => file.endsWith('.js')),
  'a script',
);

console.log(`build: ${files.length} assets, ${Math.round(css.length / 1024)} KB of CSS`);
