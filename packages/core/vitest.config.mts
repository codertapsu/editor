import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'core',
    // A DOM for htmlToDoc's default parser; Node-only suites say so in a docblock.
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
  },
});
