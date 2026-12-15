import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
// The path GitHub Pages serves the playground under: the pages are tested as they are published.
const BASE = '/editor/';
const CI = Boolean(process.env['CI']);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: CI,
  workers: CI ? 2 : undefined,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}${BASE}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone-chromium', use: { ...devices['Pixel 7'] } },
    { name: 'desktop-webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'phone-webkit', use: { ...devices['iPhone 15'] } },
  ],
  webServer: {
    // The playground needs the packages built first (pnpm run build at the root).
    command: `pnpm --filter playground run build && pnpm --filter playground run preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    env: { PLAYGROUND_BASE: BASE },
    url: `http://127.0.0.1:${PORT}${BASE}`,
    reuseExistingServer: !CI,
    timeout: 120_000,
  },
});
