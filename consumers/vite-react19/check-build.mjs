// What the build must hold: the editor's compiled styles, the read view's Sass
// drawn under the scope the app set, not the default one, Prettier (Beautify's
// formatter) only in chunks loaded on the first press, and a sheet's own
// Vietnamese, or the to-do actions', only in the chunk that brings it.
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
const html = readFileSync('dist/index.html', 'utf8');
const entry = /<script type="module"[^>]* src="\/assets\/([^"]+\.js)"/.exec(html)?.[1];
assert.ok(entry && files.includes(entry), 'a script');
// What the page loads first: the entry, and the chunks it imports, which index.html preloads.
const first = new Set([
  entry,
  ...Array.from(html.matchAll(/<link rel="modulepreload"[^>]* href="\/assets\/([^"]+\.js)"/g), ([, file]) => file),
]);

// A string Prettier's core keeps through minifying.
const prettier = files.filter(
  (file) => file.endsWith('.js') && readFileSync(`${assets}/${file}`, 'utf8').includes("Couldn't resolve parser"),
);
assert.equal(prettier.length, 1, "Prettier's core, in one chunk");
assert.notEqual(prettier[0], entry, 'Prettier, outside the first load');

// A word only version history's table holds, one only the shortcuts', one only
// the to-do actions', one only AI help's and one only the template sheet's:
// each comes with its own chunk, which the editor adds to its words as the
// chunk comes (addEditorWords). A build that dropped the table, as a bundler
// drops a module nothing takes a value from, or the code of a chunk's entry
// that only re-exports, would have none.
for (const word of [
  'Chưa có phiên bản nào.',
  'Không có phím tắt nào khớp.',
  'Không thực hiện được: {{ label }}',
  'Chưa có gì được gửi đi cho đến khi bạn chọn một thao tác.',
  'Chưa có mẫu nào.',
]) {
  const holding = files.filter(
    (file) => file.endsWith('.js') && readFileSync(`${assets}/${file}`, 'utf8').includes(word),
  );
  assert.equal(holding.length, 1, `${word} in one chunk`);
  assert.ok(!first.has(holding[0]), `${word} in a chunk loaded later`);
}

console.log(`build: ${files.length} assets, ${Math.round(css.length / 1024)} KB of CSS`);
