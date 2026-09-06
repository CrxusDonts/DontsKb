import { expect, test, type Page, type Request, type TestInfo } from '@playwright/test';

const loginPath = '/api/v1/auth/login';
const loginRateLimitBudgetMs = 125_000;
const maximumRateLimitRetries = 2;

function e2eCredentials(): { email: string; password: string } {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (email === undefined || password === undefined) {
    throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');
  }
  return { email, password };
}

function retryAfterMilliseconds(value: string | undefined): number | null {
  if (value === undefined) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

export function bearerHeaders(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` };
}

export async function expectAuthenticatedWorkspace(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Create new page', exact: true })).toBeVisible();
}

export async function signInThroughUi(page: Page, testInfo: TestInfo): Promise<{ accessToken: string }> {
  const { email, password } = e2eCredentials();
  testInfo.setTimeout(testInfo.timeout + loginRateLimitBudgetMs);
  await page.goto('/login');
  const apiOrigin = new URL(page.url()).origin;
  let observedAccessToken: string | undefined;
  const captureAuthorizedBusinessRequest = (request: Request) => {
    const requestUrl = new URL(request.url());
    const path = requestUrl.pathname;
    const authorization = request.headers()['authorization'];
    if (requestUrl.origin === apiOrigin && path.startsWith('/api/v1/') && !path.startsWith('/api/v1/auth/')
      && authorization?.startsWith('Bearer ') === true) {
      observedAccessToken = authorization.slice('Bearer '.length);
    }
  };
  page.on('request', captureAuthorizedBusinessRequest);

  try {
    let remainingWaitMs = loginRateLimitBudgetMs;
    for (let attempt = 1; attempt <= maximumRateLimitRetries + 1; attempt += 1) {
      await page.getByLabel('Email', { exact: true }).fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      const responsePromise = page.waitForResponse((response) => (
        new URL(response.url()).pathname === loginPath
          && response.request().method() === 'POST'
      ));
      await test.step(`Submit login request (attempt ${attempt})`, async () => {
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      });
      const response = await responsePromise;

      if (response.status() === 200) {
        await expectAuthenticatedWorkspace(page);
        if (observedAccessToken === undefined) {
          throw new Error('Login succeeded without an observable authorized business request.');
        }
        return { accessToken: observedAccessToken };
      }
      if (response.status() !== 429) {
        throw new Error(`Login failed with HTTP ${response.status()}; only a real 429 is retryable.`);
      }
      if (attempt > maximumRateLimitRetries) break;

      const retryAfterMs = retryAfterMilliseconds(response.headers()['retry-after']);
      const waitMs = retryAfterMs === null ? null : retryAfterMs + 250;
      if (waitMs === null || waitMs > remainingWaitMs) {
        throw new Error('Login 429 did not provide a Retry-After value within the 125 second E2E budget.');
      }
      await test.step(`Honor login Retry-After (${Math.ceil(waitMs / 1_000)} seconds)`, async () => {
        await page.waitForTimeout(waitMs);
      });
      remainingWaitMs -= waitMs;
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
    }
  } finally {
    page.off('request', captureAuthorizedBusinessRequest);
  }

  throw new Error(`Login remained throttled after ${maximumRateLimitRetries} bounded retries.`);
}
