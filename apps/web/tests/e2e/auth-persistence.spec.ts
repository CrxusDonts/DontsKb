import { expect, test } from '@playwright/test';
import { bearerHeaders, signInThroughUi } from './support/auth';

const refreshStorageKey = 'dontskb:auth:refresh:v1';

function storedRefresh(origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>, origin: string) {
  return origins.find(item => item.origin === origin)?.localStorage.find(item => item.name === refreshStorageKey);
}

test('restores from refresh-only storage and remains logged out after reopening', async ({ page, context, browser }, testInfo) => {
  test.setTimeout(180_000);
  const { accessToken } = await signInThroughUi(page, testInfo);
  const runId = Date.now().toString(36);
  const titleText = `持久登录验证 ${runId}`;
  const bodyText = `refresh-only reopen ${runId}`;

  await page.getByRole('button', { name: 'Create new page', exact: true }).click();
  await page.getByRole('textbox', { name: '页面标题', exact: true }).fill(titleText);
  await page.getByRole('textbox', { name: 'Document editor', exact: true }).fill(bodyText);
  await expect(page.getByLabel('Save status', { exact: true })).toHaveText('已保存');
  const privatePageUrl = page.url();
  const origin = new URL(privatePageUrl).origin;

  const signedInState = await context.storageState();
  expect(signedInState.cookies).toEqual([]);
  const stored = storedRefresh(signedInState.origins, origin);
  expect(stored).toBeDefined();
  expect(JSON.parse(stored!.value)).toEqual({
    refreshToken: expect.any(String),
    refreshExpiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
  });
  expect(JSON.stringify(signedInState.origins)).not.toContain(accessToken);

  await context.close();
  const reopened = await browser.newContext({
    storageState: { cookies: [], origins: signedInState.origins },
  });
  let reopenedClosed = false;
  try {
    const reopenedPage = await reopened.newPage();
    const refreshed = reopenedPage.waitForResponse((response) => (
      new URL(response.url()).pathname === '/api/v1/auth/refresh'
        && response.request().method() === 'POST'
        && response.status() === 200
    ));
    await reopenedPage.goto(privatePageUrl);
    const refreshResponse = await refreshed;
    expect(refreshResponse.request().headers()['authorization']).toMatch(/^Bearer \S+$/);
    expect(refreshResponse.request().headers()['cookie']).toBeUndefined();
    await expect(reopenedPage.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(titleText);
    await expect(reopenedPage.getByRole('textbox', { name: 'Document editor', exact: true })).toContainText(bodyText);

    const loggedOut = reopenedPage.waitForResponse((response) => (
      new URL(response.url()).pathname === '/api/v1/auth/logout'
        && response.request().method() === 'POST'
        && response.status() === 204
    ));
    await reopenedPage.getByRole('button', { name: '退出登录', exact: true }).click();
    const logoutResponse = await loggedOut;
    expect(logoutResponse.request().headers()['authorization']).toMatch(/^Bearer \S+$/);
    expect(logoutResponse.request().headers()['cookie']).toBeUndefined();
    await expect(reopenedPage.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
    await expect(reopenedPage.getByRole('textbox', { name: '页面标题', exact: true })).toHaveCount(0);
    await expect(reopenedPage.getByRole('textbox', { name: 'Document editor', exact: true })).toHaveCount(0);
    expect(await reopenedPage.evaluate(key => localStorage.getItem(key), refreshStorageKey)).toBeNull();

    const invalidated = await reopenedPage.request.get(new URL('/api/v1/auth/me', origin).toString(), {
      headers: bearerHeaders(accessToken),
    });
    expect(invalidated.status()).toBe(401);

    const loggedOutState = await reopened.storageState();
    expect(loggedOutState.cookies).toEqual([]);
    expect(storedRefresh(loggedOutState.origins, origin)).toBeUndefined();
    await reopened.close();
    reopenedClosed = true;

    const reopenedLoggedOut = await browser.newContext({
      storageState: { cookies: [], origins: loggedOutState.origins },
    });
    try {
      const loggedOutPage = await reopenedLoggedOut.newPage();
      await loggedOutPage.goto(privatePageUrl);
      await expect(loggedOutPage.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
      await expect(loggedOutPage.getByRole('textbox', { name: '页面标题', exact: true })).toHaveCount(0);
      await expect(loggedOutPage.getByRole('textbox', { name: 'Document editor', exact: true })).toHaveCount(0);
      expect(await loggedOutPage.evaluate(key => localStorage.getItem(key), refreshStorageKey)).toBeNull();
    } finally {
      await reopenedLoggedOut.close();
    }
  } finally {
    if (!reopenedClosed) await reopened.close();
  }
});
