import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const ignoreHTTPSErrors = process.env.E2E_IGNORE_HTTPS_ERRORS === 'true';
const browserSelection = process.env.E2E_BROWSER ?? 'chromium';

if (ignoreHTTPSErrors) {
  const hostname = new URL(baseURL).hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    throw new Error('E2E_IGNORE_HTTPS_ERRORS=true is limited to local test URLs.');
  }
}

const browserProjects = {
  chromium: {
    name: 'chromium',
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1280, height: 800 },
    },
  },
  webkit: {
    name: 'webkit',
    use: {
      ...devices['Desktop Safari'],
      viewport: { width: 1280, height: 800 },
    },
  },
};

if (!['chromium', 'webkit', 'all'].includes(browserSelection)) {
  throw new Error(`Unknown E2E_BROWSER value: ${browserSelection}. Expected chromium, webkit, or all.`);
}

const projects =
  browserSelection === 'all'
    ? [browserProjects.chromium, browserProjects.webkit]
    : [browserProjects[browserSelection as 'chromium' | 'webkit']];

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/support/auth-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL,
    ignoreHTTPSErrors,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects,
});
