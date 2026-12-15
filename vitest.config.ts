import { defineConfig } from 'vitest/config';

// Each package runs with its own vitest.config.ts.
export default defineConfig({
  test: {
    projects: ['packages/*'],
  },
});
