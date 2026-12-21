import { defineConfig, devices } from '@playwright/test';

/** A port of its own for each run, so that runs do not meet each other or a server already up. */
process.env.VCP_E2E_PORT ??= String(20_000 + Math.floor(Math.random() * 20_000));
const url = `http://127.0.0.1:${process.env.VCP_E2E_PORT}/`;
const size = { viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'out/e2e',
  reporter: 'list',
  // A plan keeps several cores busy: one page at a time.
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  use: { baseURL: url, locale: 'zh-CN' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...size } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], ...size } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...size } },
  ],
  webServer: {
    command: `npx vite build && npx vite preview --host 127.0.0.1 --strictPort --port ${process.env.VCP_E2E_PORT}`,
    url,
  },
});
