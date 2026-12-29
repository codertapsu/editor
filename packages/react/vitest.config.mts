import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    // Specs run against the sources of the packages they use, never a build.
    alias: [
      { find: /^@codertapsu\/editor-core$/, replacement: at('../core/src/index.ts') },
      { find: /^@codertapsu\/editor-core\/collab$/, replacement: at('../core/src/collab/index.ts') },
      { find: /^@codertapsu\/editor-core\/date-query$/, replacement: at('../core/src/date-query.ts') },
      { find: /^@codertapsu\/editor-core\/markdown$/, replacement: at('../core/src/markdown/index.ts') },
      { find: /^@codertapsu\/editor-render$/, replacement: at('../render/src/index.ts') },
      { find: /^@codertapsu\/editor-render\/code-highlighter$/, replacement: at('../render/src/code-highlighter.ts') },
      { find: /^@codertapsu\/editor-render\/comments$/, replacement: at('../render/src/comment-marks.ts') },
      { find: /^@codertapsu\/editor-render\/image-viewer$/, replacement: at('../render/src/image-viewer.ts') },
      { find: /^@codertapsu\/editor-render\/interactive$/, replacement: at('../render/src/interactive-blocks.ts') },
      { find: /^@codertapsu\/editor-render\/link-previews$/, replacement: at('../render/src/link-previews.ts') },
      { find: /^@codertapsu\/editor-render\/print$/, replacement: at('../render/src/print.ts') },
      {
        find: /^@codertapsu\/editor-render\/reference-pictures$/,
        replacement: at('../render/src/reference-pictures.ts'),
      },
      { find: /^@codertapsu\/editor-render\/reference-states$/, replacement: at('../render/src/reference-states.ts') },
      { find: /^@testing\/(.*)$/, replacement: at('../../testing/$1') },
    ],
  },
  test: {
    name: 'react',
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.spec.{ts,tsx}'],
    setupFiles: [at('../../testing/editor-views.ts')],
  },
});
