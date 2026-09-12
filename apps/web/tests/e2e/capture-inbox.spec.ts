import { expect, type Page, test } from '@playwright/test';
import type { Capture } from '../../src/features/captures/capture-api';

// Public HTTP fixtures exercise the actual app/router in native Chromium, without account credentials.
test.use({ trace: 'off' });
async function fixture(page: Page) {
  const captures: Capture[] = Array.from({ length: 40 }, (_, index) => ({
    id: `capture-${index}`,
    workspaceId: 'fixture-workspace',
    actorId: 'fixture-actor',
    clientOperationId: `fixture-${index}`,
    kind: 'link',
    source: 'extension',
    rawText: `https://example.com/article/${index}`,
    sourceUrl: `https://example.com/article/${index}`,
    userTitle: null,
    note: null,
    displayTitle: `设计参考 ${index}`,
    previewTitle: `设计参考 ${index}`,
    previewDescription: '值得留下的设计细节与交互观察。',
    previewSiteName: 'Example',
    previewImageAssetId: null,
    previewStatus: 'ready',
    previewSourceRevision: 1,
    revision: 1,
    trashedAt: null,
    createdAt: '2026-09-13T00:00:00Z',
    updatedAt: '2026-09-13T00:00:00Z',
    assetIds: [],
  }));
  let conflict = false;
  let failTrash = false;
  let deferUpdates = false;
  let releaseUpdate: (() => void) | undefined;
  let logoutCalls = 0;
  await page.addInitScript(() =>
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
    ),
  );
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/logout') {
      logoutCalls++;
      await route.fulfill({ status: 204 });
      return;
    }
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
    if (path === '/api/v1/captures') {
      const query = url.searchParams.get('query') ?? '';
      const list = captures.filter(
        capture =>
          Boolean(capture.trashedAt) === (url.searchParams.get('trashed') === 'true') &&
          capture.displayTitle.includes(query),
      );
      const offset = Number(url.searchParams.get('cursor') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 20);
      await route.fulfill({
        json: {
          items: list.slice(offset, offset + limit),
          nextCursor: offset + limit < list.length ? String(offset + limit) : null,
        },
      });
      return;
    }
    const match = /^\/api\/v1\/captures\/(capture-\d+)(?:\/(trash|restore))?$/.exec(path);
    if (match) {
      const capture = captures.find(item => item.id === match[1])!;
      if (request.method() === 'GET') {
        await route.fulfill({ json: capture });
        return;
      }
      if ((conflict && request.method() === 'PATCH') || request.postDataJSON().baseRevision !== capture.revision) {
        await route.fulfill({ status: 409, json: { code: 'CAPTURE_REVISION_CONFLICT' } });
        return;
      }
      if (match[2] === 'trash' && failTrash) {
        await route.fulfill({ status: 503, json: {} });
        return;
      }
      if (request.method() === 'PATCH') {
        if (deferUpdates)
          await new Promise<void>(resolve => {
            releaseUpdate = resolve;
          });
        Object.assign(capture, request.postDataJSON());
        capture.displayTitle = capture.userTitle ?? capture.previewTitle!;
      } else capture.trashedAt = match[2] === 'trash' ? new Date().toISOString() : null;
      capture.revision++;
      await route.fulfill({
        json: {
          captureId: capture.id,
          revision: capture.revision,
          previewStatus: capture.previewStatus,
          duplicateUrl: false,
          webPath: `/captures/${capture.id}`,
        },
      });
      return;
    }
    await route.fulfill({ json: [] });
  });
  return {
    captures,
    deferUpdates: () => {
      deferUpdates = true;
    },
    releaseUpdates: () => {
      deferUpdates = false;
      releaseUpdate?.();
    },
    logoutCalls: () => logoutCalls,
    setConflict: (value: boolean) => {
      conflict = value;
    },
    setFailTrash: (value: boolean) => {
      failTrash = value;
    },
  };
}
for (const width of [375, 1024])
  test(`${width}px detail deep link preserves query, loaded pages, scroll and focus on return`, async ({
    page,
  }, testInfo) => {
    await fixture(page);
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/captures?query=设计&kind=link&source=extension');
    await page.getByRole('button', { name: '加载更多' }).click();
    const link = page.getByRole('link', { name: '打开卡片：设计参考 25', exact: true });
    await link.scrollIntoViewIfNeeded();
    await link.focus();
    const before = await page.evaluate(() => scrollY);
    await link.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: '设计参考 25' })).toBeFocused();
    await expect(page).toHaveURL(/\/captures\/capture-25/);
    expect(new URL(page.url()).searchParams.get('kind')).toBe('link');
    await expect(page.locator('.capture-workspace > .capture-inbox'))[width === 375 ? 'toBeHidden' : 'toBeVisible']();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('.capture-detail').evaluate(async node => {
      await Promise.all(node.getAnimations().map(animation => animation.finished));
    });
    await page.screenshot({ path: testInfo.outputPath('capture-detail.png') });
    await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
    await expect(link).toBeFocused();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
    expect(new URL(page.url()).searchParams.get('query')).toBe('设计');
    expect(new URL(page.url()).searchParams.get('source')).toBe('extension');
    await expect(page.getByRole('link', { name: '打开卡片：设计参考 39', exact: true })).toHaveCount(1);
    await link.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: '设计参考 25' })).toBeFocused();
    await page.goBack();
    await expect(link).toBeFocused();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
    await page.goForward();
    await expect(page.getByRole('heading', { level: 1, name: '设计参考 25' })).toBeFocused();
  });
test('conflict preserves input, rejected history departure stays put, and reload is explicit', async ({ page }) => {
  const state = await fixture(page);
  await page.goto('/captures?kind=link');
  await page.getByRole('link', { name: '打开卡片：设计参考 0', exact: true }).click();
  await page.getByLabel('我的备注').fill('本地新增');
  state.setConflict(true);
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByText('卡片已在其他位置更新')).toBeVisible();
  await expect(page.getByLabel('我的备注')).toHaveValue('本地新增');
  await page.goBack();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(page).toHaveURL(/capture-0/);
  await expect(page.getByLabel('我的备注')).toHaveValue('本地新增');
  state.captures[0]!.note = '服务器版本';
  state.captures[0]!.revision = 3;
  await page.getByRole('button', { name: '重新载入服务器版本' }).click();
  await expect(page.getByLabel('我的备注')).toHaveValue('服务器版本');
});
test('trash failure rolls back, undo survives returning to list, and recycle restore has no permanent delete', async ({
  page,
}) => {
  const state = await fixture(page);
  await page.goto('/captures');
  const link = page.getByRole('link', { name: '打开卡片：设计参考 0', exact: true });
  await link.click();
  state.setFailTrash(true);
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await expect(page.getByText('操作尚未完成，请重试。')).toBeVisible();
  await expect(link).toBeVisible();
  state.setFailTrash(false);
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await expect(page.getByRole('button', { name: '撤销移入回收站' })).toBeVisible();
  await expect(link).toHaveCount(0);
  await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
  await page.getByRole('button', { name: '撤销移入回收站' }).click();
  await expect(link).toBeVisible();
  await link.click();
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await expect(page.getByRole('button', { name: '撤销移入回收站' })).toBeVisible();
  await expect(page.getByRole('button', { name: '撤销移入回收站' })).toBeHidden({ timeout: 7000 });
  await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
  await page.getByRole('button', { name: '回收站', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('trashed')).toBe('true');
  await link.click();
  await expect(page.getByRole('button', { name: /永久删除/ })).toHaveCount(0);
  await page.getByRole('button', { name: '恢复卡片', exact: true }).click();
  await expect(page.getByText('已恢复到收集箱')).toBeVisible();
});
test('legacy q/type deep links and reduced motion remain accessible without scroll locks', async ({
  page,
}, testInfo) => {
  await fixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/captures/capture-1?q=设计&type=link');
  await expect(page.getByRole('heading', { name: '设计参考 1', level: 1 })).toBeFocused();
  expect(await page.locator('.capture-detail').evaluate(node => node.getAnimations().length)).toBe(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
  await page.screenshot({ path: testInfo.outputPath('capture-detail-dark.png') });
  await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('kind')).toBe('link');
  expect(new URL(page.url()).searchParams.get('query')).toBe('设计');
});

test('undoing A while editing B retains B input and writes only B', async ({ page }) => {
  const state = await fixture(page);
  await page.goto('/captures');
  await page.getByRole('link', { name: '打开卡片：设计参考 0', exact: true }).click();
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await page.getByRole('button', { name: '撤销移入回收站' }).waitFor();
  await page.getByRole('link', { name: '打开卡片：设计参考 1', exact: true }).click();
  await page.getByLabel('我的备注').fill('B 的本地输入');
  await page.getByRole('button', { name: '撤销移入回收站' }).click();
  await expect(page.getByRole('button', { name: '撤销移入回收站' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '设计参考 1', level: 1 })).toBeVisible();
  await expect(page.getByLabel('我的备注')).toHaveValue('B 的本地输入');
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByText('修改已保存')).toBeVisible();
  expect(state.captures[1]!.note).toBe('B 的本地输入');
  expect(state.captures[0]!.note).toBeNull();
});
test('logout keeps dirty and pending detail edits until confirmation or mutation completion', async ({ page }) => {
  const state = await fixture(page);
  await page.goto('/captures/capture-0');
  await page.getByLabel('我的备注').fill('退出前的修改');
  const logout = async () => {
    if (!(await page.getByRole('button', { name: '退出登录', exact: true }).isVisible()))
      await page.getByRole('button', { name: '账号菜单' }).click();
    await page.getByRole('button', { name: '退出登录', exact: true }).click();
  };
  await logout();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(page.getByLabel('我的备注')).toHaveValue('退出前的修改');
  expect(state.logoutCalls()).toBe(0);
  state.deferUpdates();
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByRole('button', { name: '正在处理…' })).toBeVisible();
  await logout();
  await expect(page.getByText('正在处理修改，请稍后再离开。')).toBeVisible();
  expect(state.logoutCalls()).toBe(0);
  state.releaseUpdates();
  await expect(page.getByText('修改已保存')).toBeVisible();
  await page.getByLabel('我的备注').fill('再次修改');
  await logout();
  await page.getByRole('button', { name: '放弃修改并离开', exact: true }).click();
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
  expect(state.logoutCalls()).toBe(1);
});
