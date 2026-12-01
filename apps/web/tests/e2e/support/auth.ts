import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type BrowserContext, expect, type Page } from '@playwright/test';

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;
const sessionPrefix = 'dontskb:backend:session:v1:';

/** Submit and clear within one browser task, before Playwright can take a snapshot. */
export async function submitTestLogin(page: Page, username: string, password: string): Promise<void> {
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(secret => {
    const input = document.querySelector<HTMLInputElement>('#login-password')!;
    try {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, secret);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      // React reads FormData synchronously before signIn's first await.
      input.form!.requestSubmit();
    } finally {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, password);
}

export async function submitOwnerLogin(page: Page): Promise<void> {
  const password = process.env.DONTSKB_TEST_PASSWORD;
  if (!password) throw new Error('Requires DONTSKB_TEST_PASSWORD.');
  await submitTestLogin(page, 'owner', password);
}

/** One owner login per Playwright run; only expiry or HTTP 401 permits renewal. */
export async function loginAsOwner(page: Page): Promise<void> {
  const path = process.env.DONTSKB_E2E_AUTH_STATE;
  if (!path) throw new Error('Missing per-run auth state path; run with playwright.config.ts.');
  let state: StorageState | undefined;
  try {
    state = JSON.parse(await readFile(path, 'utf8')) as StorageState;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Cannot read isolated auth state.');
  }
  await page.goto('/login');
  if (state) {
    const status = await page.evaluate(
      async ({ origins, prefix }) => {
        const entries = origins.find(item => item.origin === location.origin)?.localStorage ?? [];
        const stored = entries.find(item => item.name.startsWith(prefix));
        if (!stored) return 401;
        const session = JSON.parse(stored.value);
        if (Date.parse(session.expiresAt) <= Date.now()) return 401;
        const response = await fetch('/api/v1/auth/me', {
          headers: { Authorization: `Bearer ${session.token}` },
          credentials: 'omit',
          cache: 'no-store',
        });
        if (response.ok) localStorage.setItem(stored.name, stored.value);
        return response.status;
      },
      { origins: state.origins, prefix: sessionPrefix },
    );
    if (status >= 200 && status < 300) {
      await page.goto('/');
      await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeAttached();
      return;
    }
    if (status !== 401) throw new Error('Session validation unavailable; not attempting another login.');
    await page.evaluate(prefix => {
      for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
    }, sessionPrefix);
    await page.goto('/login');
  }
  await submitOwnerLogin(page);
  await expect
    .poll(
      async () => {
        if (new URL(page.url()).pathname !== '/login') return 'authenticated';
        if (await page.getByRole('alert').isVisible()) return 'rejected';
        return 'pending';
      },
      { message: 'Owner login must complete without exposing credentials' },
    )
    .not.toBe('pending');
  if (new URL(page.url()).pathname === '/login') throw new Error('Owner login rejected; password already cleared.');
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeAttached();
  const captured = await page.context().storageState();
  const isolated: StorageState = {
    cookies: [],
    origins: captured.origins
      .filter(item => item.origin === new URL(page.url()).origin)
      .map(item => ({
        origin: item.origin,
        localStorage: item.localStorage.filter(entry => entry.name.startsWith(sessionPrefix)),
      })),
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(isolated), { mode: 0o600 });
}
