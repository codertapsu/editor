import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const page = (name: string) => fileURLToPath(new URL(`${name}.html`, import.meta.url));

export default defineConfig({
  // A site served under a path (GitHub Pages serves it under the repository's name) sets it here.
  base: process.env['PLAYGROUND_BASE'] ?? '/',
  plugins: [react()],
  build: {
    // The editor's lazy pieces (Beautify's formatter, the emoji data) are large on their own.
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      input: { index: page('index'), shared: page('shared'), mount: page('mount'), comment: page('comment') },
    },
  },
});
