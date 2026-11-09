import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { loginAsOwner, submitOwnerLogin } from '../support/auth';

test.skip(!process.env.DONTSKB_TEST_PASSWORD, 'Requires DONTSKB_TEST_PASSWORD.');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function containsPassword(directory: string): Promise<boolean> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      if (await containsPassword(path)) return true;
    } else if (entry.isFile() && (await readFile(path)).includes(Buffer.from(process.env.DONTSKB_TEST_PASSWORD!))) {
      return true;
    }
  }
  return false;
}

for (const outcome of ['rejected', 'rate-limited', 'network', 'pending'] as const) {
  test(`login ${outcome} clears secrets before diagnostics`, async ({ page }, testInfo) => {
    await page.route('**/api/v1/auth/login', async route => {
      if (outcome === 'network') await route.abort();
      else if (outcome === 'pending') await new Promise<void>(resolve => page.once('close', () => resolve()));
      else
        await route.fulfill({ status: outcome === 'rejected' ? 401 : 429, json: { code: 'error', desc: 'Rejected' } });
    });
    await page.goto('/login');
    await submitOwnerLogin(page);
    expect(await page.locator('#login-password').evaluate((input: HTMLInputElement) => input.value === '')).toBe(true);
    if (outcome !== 'pending') await expect(page.getByRole('alert')).toBeVisible();
    const snapshot = await page.locator('body').ariaSnapshot();
    expect(snapshot.includes(process.env.DONTSKB_TEST_PASSWORD!)).toBe(false);
    await writeFile(testInfo.outputPath('login-diagnostic.md'), snapshot);
    expect(await containsPassword(resolve('test-results')), 'Artifacts must not contain the test password').toBe(false);
  });
}

test('owner session is reused across contexts and renewed only after invalidation', async ({ browser }) => {
  const first = await browser.newPage();
  const second = await browser.newPage();
  const expired = await browser.newPage();
  let logins = 0;
  for (const page of [first, second, expired]) {
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/v1/auth/login') logins++;
    });
  }
  try {
    await loginAsOwner(first);
    await loginAsOwner(second);
    expect(logins).toBeLessThanOrEqual(1);
    // Simulate server-side invalidation for the validation probe only.
    await expired.route(
      '**/api/v1/auth/me',
      async route => {
        await route.fulfill({ status: 401, json: { code: 'unauthorized', desc: 'Expired' } });
      },
      { times: 1 },
    );
    const before = logins;
    await loginAsOwner(expired);
    expect(logins - before).toBe(1);
  } finally {
    await first.context().close();
    await second.context().close();
    await expired.context().close();
  }
});
