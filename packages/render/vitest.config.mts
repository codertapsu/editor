import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    // Specs run against the sources of the packages they use, never a build.
    alias: [
      { find: /^@codertapsu\/editor-core$/, replacement: at('../core/src/index.ts') },
      { find: /^@codertapsu\/editor-core\/collab$/, replacement: at('../core/src/collab/index.ts') },
      { find: /^@testing\/(.*)$/, replacement: at('../../testing/$1') },
    ],
  },
  test: {
    name: 'render',
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.spec.ts'],
  },
});
