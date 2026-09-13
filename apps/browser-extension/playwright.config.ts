import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 90000,
  retries: 0,
  use: { trace: 'off', video: 'off', screenshot: 'off' },
  reporter: 'list',
});
