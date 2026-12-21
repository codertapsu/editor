// What each entry adds to an app, brotli-compressed, against a budget: `pnpm run size` after
// `pnpm run build`, and CI fails past one. The peers are left out (Tiptap, ProseMirror, React, Yjs,
// and each other), since an app has them anyway.
//
// A dynamic import is a chunk of its own, which an app loads only when it is needed. So the editor
// has two budgets: its first load (the entry and what it imports statically), and everything it
// can load later too (the emoji picker and its data). So has `./prettier`, Beautify's formatter,
// which is measured with Prettier: a few hundred bytes up front, and Prettier on the first press.
// So has the read view's `./interactive`, whose picture viewer loads on the first picture opened.

const PEERS = [
  '@tiptap',
  'react',
  'react-dom',
  'yjs',
  'y-protocols',
  '@codertapsu/editor-core',
  '@codertapsu/editor-render',
];

/** @param {string} name @param {string} path @param {string} limit @param {object} [options] */
const entry = (name, path, limit, options = {}) => ({ name, path, import: '*', ignore: PEERS, limit, ...options });

/** @param {string} name @param {string} path @param {string} limit */
const stylesheet = (name, path, limit) => ({ name, path, rolldown: false, limit });

export default [
  entry('@codertapsu/editor-core', 'packages/core/dist/esm/index.js', '22.6 kB'),
  entry('@codertapsu/editor-core/collab', 'packages/core/dist/esm/collab/index.js', '11.5 kB'),
  entry('@codertapsu/editor-render', 'packages/render/dist/esm/index.js', '5.5 kB'),
  entry('@codertapsu/editor-render/interactive, first load', 'packages/render/dist/esm/interactive-blocks.js', '3 kB', {
    entry: ['index'],
  }),
  entry(
    '@codertapsu/editor-render/interactive, with what it loads later',
    'packages/render/dist/esm/interactive-blocks.js',
    '6.1 kB',
  ),
  entry('@codertapsu/editor-render/image-viewer', 'packages/render/dist/esm/image-viewer.js', '3.25 kB'),
  entry('@codertapsu/editor-render/code-highlighter', 'packages/render/dist/esm/code-highlighter.js', '35 kB'),
  stylesheet('@codertapsu/editor-render/content.css', 'packages/render/dist/content.css', '7.4 kB'),
  entry('@codertapsu/editor-react, first load', 'packages/react/dist/index.js', '68 kB', { entry: ['index'] }),
  entry('@codertapsu/editor-react, with what it loads later', 'packages/react/dist/index.js', '160 kB'),
  entry('@codertapsu/editor-react/collab', 'packages/react/dist/collab.js', '1 kB'),
  entry('@codertapsu/editor-react/prettier, first load', 'packages/react/dist/prettier.js', '1 kB', {
    entry: ['index'],
  }),
  entry('@codertapsu/editor-react/prettier, with what it loads later', 'packages/react/dist/prettier.js', '550 kB'),
  stylesheet('@codertapsu/editor-react/editor.css', 'packages/react/dist/editor.css', '9.5 kB'),
];
