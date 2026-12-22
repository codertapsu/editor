// What the build must hold: the read view's compiled styles, and the editor's
// Sass drawn in the app's layer under the host the app set, not the default one.
// Prettier, an optional peer this app leaves out, is neither installed nor in
// the build: webpack fails on an import it cannot resolve, even a dynamic one,
// so the build itself shows that nothing this app uses reaches Prettier. A
// sheet's own Vietnamese, or the to-do actions', is in the chunk that brings
// it, and only there.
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

// A word only version history's table holds, one only the shortcuts', one only
// the to-do actions', one only AI help's and one only the template sheet's:
// each comes with its own chunk, which the editor adds to its words as the
// chunk comes (addEditorWords). A build that dropped the table, as a bundler
// drops a module nothing takes a value from, would have none; main.js is what
// the page loads first, every other script what it loads later.
for (const word of [
  'Chưa có phiên bản nào.',
  'Không có phím tắt nào khớp.',
  'Không thực hiện được: {{ label }}',
  'Chưa có gì được gửi đi cho đến khi bạn chọn một thao tác.',
  'Chưa có mẫu nào.',
]) {
  const holding = files.filter((file) => file.endsWith('.js') && readFileSync(`dist/${file}`, 'utf8').includes(word));
  assert.equal(holding.length, 1, `${word} in one script`);
  assert.notEqual(holding[0], 'main.js', `${word} in a chunk loaded later`);
}

console.log(`build: ${files.length} files, ${Math.round(css.length / 1024)} KB of CSS`);
