// What the build must hold: the editor's compiled styles, the read view's Sass
// drawn under the scope the app set, not the default one, and Prettier
// (Beautify's formatter) only in chunks loaded on the first press.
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
const entry = /<script type="module"[^>]* src="\/assets\/([^"]+\.js)"/.exec(
  readFileSync('dist/index.html', 'utf8'),
)?.[1];
assert.ok(entry && files.includes(entry), 'a script');

// A string Prettier's core keeps through minifying.
const prettier = files.filter(
  (file) => file.endsWith('.js') && readFileSync(`${assets}/${file}`, 'utf8').includes("Couldn't resolve parser"),
);
assert.equal(prettier.length, 1, "Prettier's core, in one chunk");
assert.notEqual(prettier[0], entry, 'Prettier, outside the first load');

console.log(`build: ${files.length} assets, ${Math.round(css.length / 1024)} KB of CSS`);
