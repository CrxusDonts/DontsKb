import { expect, type BrowserContext, test } from '@playwright/test';
test.use({ trace: 'off' });
type Preferences = {
  userId: string;
  theme: 'system' | 'light' | 'dark';
  readingFont: 'sans' | 'serif';
  readingWidth: 'standard' | 'wide';
  updatedAt: string | null;
};
const defaults = (userId: string): Preferences => ({
  userId,
  theme: 'system',
  readingFont: 'sans',
  readingWidth: 'standard',
  updatedAt: null,
});
const settings = {
  encryptionAvailable: false,
  updatedAt: null,
  connections: [],
  defaultModelId: null,
  tavily: {
    enabled: false,
    apiKeyConfigured: false,
    searchDepth: 'basic',
    maxResults: 5,
    includeDomains: [],
    excludeDomains: [],
  },
  langfuse: {
    enabled: false,
    baseUrl: 'https://cloud.langfuse.com',
    publicKeyConfigured: false,
    secretKeyConfigured: false,
    captureContent: false,
  },
};
async function connect(
  context: BrowserContext,
  remote: Map<string, Preferences>,
  userId: string,
  state: { fail: boolean; readFail?: boolean; settingsFail?: boolean },
) {
  await context.addInitScript(() => {
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
    );
  });
  await context.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/v1/auth/refresh') {
      await route.fulfill({
        json: {
          tokenType: 'Bearer',
          accessToken: 'fixture-only',
          expiresIn: 900,
          refreshToken: 'fixture-only',
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        },
      });
      return;
    }
    if (path === '/api/v1/auth/me') {
      await route.fulfill({ json: { userId, workspaceId: 'fixture-workspace' } });
      return;
    }
    if (path === '/api/v1/settings/preferences') {
      if (req.method() === 'GET' && state.readFail) {
        await route.fulfill({ status: 503, json: { detail: 'fixture read unavailable' } });
        return;
      }
      let value = remote.get(userId) ?? defaults(userId);
      if (req.method() === 'PATCH') {
        if (state.fail) {
          await route.fulfill({ status: 503, json: { detail: 'fixture offline' } });
          return;
        }
        const { initializeOnly, ...patch } = req.postDataJSON();
        if (!initializeOnly || !value.updatedAt) {
          value = { ...value, ...patch, updatedAt: new Date().toISOString() };
          remote.set(userId, value);
        }
      }
      await route.fulfill({ json: value });
      return;
    }
    if (path === '/api/v1/settings') {
      if (state.settingsFail) {
        await route.fulfill({ status: 503, json: { detail: 'fixture settings unavailable' } });
        return;
      }
      await route.fulfill({ json: settings });
      return;
    }
    if (path === '/api/v1/captures') {
      await route.fulfill({ json: { items: [], nextCursor: null } });
      return;
    }
    if (path === '/api/v1/documents/tree') {
      await route.fulfill({ json: { items: [] } });
      return;
    }
    await route.fulfill({ json: [] });
  });
}
test('preferences survive reload and restore on another device without a browser cache', async ({
  browser,
  baseURL,
}, testInfo) => {
  const remote = new Map<string, Preferences>();
  const state = { fail: false };
  const first = await browser.newContext();
  await connect(first, remote, 'account-a', state);
  const page = await first.newPage();
  await page.goto(`${baseURL}/settings`);
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await page.getByRole('button', { name: '衬线', exact: true }).click();
  await page.getByRole('button', { name: '宽版', exact: true }).click();
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  expect(remote.get('account-a')).toMatchObject({ theme: 'dark', readingFont: 'serif', readingWidth: 'wide' });
  await page.reload();
  await expect(page.getByRole('button', { name: '深色', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const second = await browser.newContext();
  await connect(second, remote, 'account-a', state);
  const fresh = await second.newPage();
  await fresh.goto(`${baseURL}/settings`);
  await expect(fresh.getByRole('button', { name: '深色', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(fresh.getByRole('button', { name: '衬线', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(fresh.getByRole('button', { name: '宽版', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(fresh.locator('html')).toHaveAttribute('data-theme', 'dark');
  if (process.env.PREFERENCES_SCREENSHOT_DIR && testInfo.project.name === 'chromium') {
    await fresh.screenshot({
      path: `${process.env.PREFERENCES_SCREENSHOT_DIR}/settings-account-dark.png`,
      fullPage: true,
    });
  }
  await first.close();
  await second.close();
});
test('failed auto-save stays visible and safely resumes after reload', async ({ context, page }) => {
  const remote = new Map<string, Preferences>([
    ['account-a', { ...defaults('account-a'), updatedAt: '2026-10-06T00:00:00Z' }],
  ]);
  const state = { fail: false };
  await connect(context, remote, 'account-a', state);
  await page.goto('/settings');
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  state.fail = true;
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await expect(page.getByRole('alert', { name: '账号偏好保存状态' })).toContainText('偏好尚未保存到账号');
  expect(remote.get('account-a')?.theme).toBe('system');
  state.fail = false;
  await page.getByRole('button', { name: '重试保存偏好' }).click();
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  expect(remote.get('account-a')?.theme).toBe('dark');
  state.fail = true;
  await page.getByRole('button', { name: '浅色', exact: true }).click();
  await expect(page.getByRole('alert', { name: '账号偏好保存状态' })).toContainText('偏好尚未保存到账号');
  state.fail = false;
  await page.reload();
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  expect(remote.get('account-a')?.theme).toBe('light');
  await expect(page.getByRole('button', { name: '浅色', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
test('system theme follows the current device after leaving settings and refreshes account changes on focus', async ({
  context,
  page,
}) => {
  const remote = new Map<string, Preferences>([
    ['account-a', { ...defaults('account-a'), updatedAt: '2026-10-06T00:00:00Z' }],
  ]);
  await connect(context, remote, 'account-a', { fail: false });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/settings');
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  await page.getByRole('link', { name: '返回工作区' }).click();
  await page.getByRole('link', { name: '收集箱', exact: true }).click();
  await expect(page.getByRole('region', { name: '收集箱列表', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  remote.set('account-a', { ...defaults('account-a'), theme: 'light', updatedAt: '2026-10-06T01:00:00Z' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
test('account preferences remain usable when service configuration cannot load', async ({ context, page }) => {
  const remote = new Map<string, Preferences>([
    ['account-a', { ...defaults('account-a'), updatedAt: '2026-10-06T00:00:00Z' }],
  ]);
  await connect(context, remote, 'account-a', { fail: false, settingsFail: true });
  await page.goto('/settings');
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  expect(remote.get('account-a')?.theme).toBe('dark');
  await expect(page.getByText('服务器尚未设置配置加密密钥', { exact: false })).toHaveCount(0);
});
test('a failed account read disables choices until retry restores authoritative preferences', async ({
  context,
  page,
}) => {
  const remote = new Map<string, Preferences>([
    ['account-a', { ...defaults('account-a'), theme: 'dark', updatedAt: '2026-10-06T00:00:00Z' }],
  ]);
  const state = { fail: false, readFail: true };
  await connect(context, remote, 'account-a', state);
  await page.goto('/settings');
  await expect(page.getByRole('alert', { name: '账号偏好保存状态' })).toContainText('无法读取账号偏好');
  await expect(page.getByRole('button', { name: '浅色', exact: true })).toBeDisabled();
  state.readFail = false;
  await page.getByRole('button', { name: '重新读取偏好' }).click();
  await expect(page.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  await expect(page.getByRole('button', { name: '深色', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '浅色', exact: true })).toBeEnabled();
});
