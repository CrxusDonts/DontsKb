import { expect, test } from '@playwright/test';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import {
  expectBearerWithoutCookie,
  expectNoStoredAuthCookies,
  expectRefreshOnlyStorage,
  expectRefreshStorageCleared,
  expectRefreshStorageValueCleared,
} from './support/credential-safe-assertions';
import { enterEditMode } from './support/edit-mode';

const refreshStorageKey = 'dontskb:auth:refresh:v1';

test('restores from refresh-only storage and remains logged out after reopening', async ({
  page,
  context,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  const runId = Date.now().toString(36);
  const titleText = `持久登录验证 ${runId}`;
  const bodyText = `refresh-only reopen ${runId}`;

  await page.getByRole('button', { name: '新建文章', exact: true }).click();
  await page.getByRole('textbox', { name: '页面标题', exact: true }).fill(titleText);
  await page.getByRole('textbox', { name: '正文编辑器', exact: true }).fill(bodyText);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  const privatePageUrl = page.url();
  const origin = new URL(privatePageUrl).origin;

  const signedInState = await context.storageState();
  expectNoStoredAuthCookies(signedInState.cookies);
  expectRefreshOnlyStorage(signedInState.origins, origin, accessToken);

  await context.close();
  const reopened = await browser.newContext({
    storageState: { cookies: [], origins: signedInState.origins },
  });
  let reopenedClosed = false;
  try {
    const reopenedPage = await reopened.newPage();
    const refreshed = reopenedPage.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/auth/refresh' &&
        response.request().method() === 'POST' &&
        response.status() === 200,
    );
    await reopenedPage.goto(privatePageUrl);
    const refreshResponse = await refreshed;
    expectBearerWithoutCookie(refreshResponse.request().headers());
    // Reopening an existing page lands in browse mode; the title textbox below only exists while editing.
    await enterEditMode(reopenedPage);
    await expect(reopenedPage.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(titleText);
    await expect(reopenedPage.getByRole('textbox', { name: '正文编辑器', exact: true })).toContainText(bodyText);

    const loggedOut = reopenedPage.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/auth/logout' &&
        response.request().method() === 'POST' &&
        response.status() === 204,
    );
    await reopenedPage.getByRole('button', { name: '设置与帮助' }).click();
    await reopenedPage.getByRole('menuitem', { name: '退出登录', exact: true }).click();
    const logoutResponse = await loggedOut;
    expectBearerWithoutCookie(logoutResponse.request().headers());
    await expect(reopenedPage.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
    await expect(reopenedPage.getByRole('textbox', { name: '页面标题', exact: true })).toHaveCount(0);
    await expect(reopenedPage.getByRole('textbox', { name: '正文编辑器', exact: true })).toHaveCount(0);
    expectRefreshStorageValueCleared(await reopenedPage.evaluate(key => localStorage.getItem(key), refreshStorageKey));

    const invalidated = await api.get('/api/v1/auth/me');
    expect(invalidated.status()).toBe(401);

    const loggedOutState = await reopened.storageState();
    expectNoStoredAuthCookies(loggedOutState.cookies);
    expectRefreshStorageCleared(loggedOutState.origins, origin);
    await reopened.close();
    reopenedClosed = true;

    const reopenedLoggedOut = await browser.newContext({
      storageState: { cookies: [], origins: loggedOutState.origins },
    });
    try {
      const loggedOutPage = await reopenedLoggedOut.newPage();
      await loggedOutPage.goto(privatePageUrl);
      await expect(loggedOutPage.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
      await expect(loggedOutPage.getByRole('textbox', { name: '页面标题', exact: true })).toHaveCount(0);
      await expect(loggedOutPage.getByRole('textbox', { name: '正文编辑器', exact: true })).toHaveCount(0);
      expectRefreshStorageValueCleared(
        await loggedOutPage.evaluate(key => localStorage.getItem(key), refreshStorageKey),
      );
    } finally {
      await reopenedLoggedOut.close();
    }
  } finally {
    if (!reopenedClosed) await reopened.close();
  }
});
