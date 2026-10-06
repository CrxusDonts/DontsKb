import { writeFile } from 'node:fs/promises';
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
    organizationState: 'pending',
    archivedFrom: null,
    previewSourceRevision: 1,
    revision: 1,
    trashedAt: null,
    createdAt: '2026-09-13T00:00:00Z',
    updatedAt: '2026-09-13T00:00:00Z',
    assetIds: [],
    documentLinks: [],
  }));
  const generatedPages = new Map<string, Set<string>>();
  const organization = (capture: Capture, links = capture.documentLinks ?? []) => ({
    linkedDocumentCount: links.filter(link => link.status === 'active').length,
    generatedDocumentCount: links.filter(
      link => link.status === 'active' && generatedPages.get(capture.id)?.has(link.documentId),
    ).length,
    trashedDocumentCount: links.filter(link => link.status === 'trashed').length,
  });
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
    if (path === '/api/v1/auth/me') {
      await route.fulfill({ json: { userId: 'fixture-actor', workspaceId: 'fixture-workspace' } });
      return;
    }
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
          capture.displayTitle.includes(query) &&
          (!url.searchParams.get('organizationState') ||
            capture.organizationState === url.searchParams.get('organizationState')) &&
          (url.searchParams.get('unorganized') !== 'true' ||
            !(capture.documentLinks ?? []).some(link => link.status === 'active')),
      );
      const offset = Number(url.searchParams.get('cursor') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 20);
      await route.fulfill({
        json: {
          items: list.slice(offset, offset + limit).map(({ documentLinks = [], ...capture }) => ({
            ...capture,
            organization: organization(capture, documentLinks),
          })),
          nextCursor: offset + limit < list.length ? String(offset + limit) : null,
        },
      });
      return;
    }
    if (path === '/api/v1/documents/tree') {
      await route.fulfill({
        json: {
          items: [
            { id: 'page-1', title: '已有页面一' },
            { id: 'page-2', title: '已有页面二' },
          ],
        },
      });
      return;
    }
    if (path.endsWith('/document-preview')) {
      const input = request.postDataJSON();
      await route.fulfill({
        json: {
          captureId: 'capture-0',
          captureRevision: 1,
          title: input.title,
          markdown: '## 原始输入\n\n保留完整的收集内容。\n\n## 来源\n\n[原始链接](https://example.com)',
          parentId: input.parentId,
          sourceUrl: 'https://example.com',
          digest: 'a'.repeat(64),
          clientOperationId: 'preview-op',
        },
      });
      return;
    }
    if (path.endsWith('/create-document')) {
      const capture = captures[0]!;
      capture.revision = 2;
      capture.organizationState = 'organized';
      capture.documentLinks = [
        ...(capture.documentLinks ?? []),
        { documentId: 'new-page', title: request.postDataJSON().title, status: 'active' },
      ];
      generatedPages.set(capture.id, new Set(['new-page']));
      await route.fulfill({
        json: { captureId: 'capture-0', documentId: 'new-page', captureRevision: 2, webPath: '/documents/new-page' },
      });
      return;
    }
    if (path.endsWith('/document-links')) {
      const id = path.split('/').at(-2);
      const capture = captures.find(item => item.id === id)!;
      const links = request.postDataJSON().documentIds.map((documentId: string) => ({
        documentId,
        title: documentId === 'page-1' ? '已有页面一' : '已有页面二',
        status: 'active' as const,
      }));
      capture.documentLinks = [
        ...new Map([...(capture.documentLinks ?? []), ...links].map(link => [link.documentId, link])).values(),
      ];
      capture.organizationState = 'organized';
      capture.revision++;
      await route.fulfill({ json: capture.documentLinks });
      return;
    }
    const match = /^\/api\/v1\/captures\/(capture-\d+)(?:\/(trash|restore))?$/.exec(path);
    if (match) {
      const capture = captures.find(item => item.id === match[1])!;
      if (request.method() === 'GET') {
        await route.fulfill({ json: { ...capture, organization: organization(capture) } });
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

for (const width of [1440, 375]) {
  test(`${width}px collection keeps its consolidated utilities at the viewport bottom`, async ({ page }) => {
    await fixture(page);
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/captures');
    if (width < 720) await page.getByRole('button', { name: '展开整理筛选', exact: true }).click();
    const trigger = page.getByRole('button', { name: '设置与帮助', exact: true });
    await expect(trigger).toBeInViewport();
    const box = await trigger.boundingBox();
    expect(box!.y + box!.height).toBeGreaterThan(750);
    expect(box!.y + box!.height).toBeLessThanOrEqual(812);
    await expect(page.getByRole('button', { name: '收集回收站', exact: true })).toHaveCount(0);
    await trigger.click();
    await page.getByRole('menuitem', { name: '回收站', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '回收站', exact: true });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('menu', { name: '工作区工具' })).toHaveCount(0);
    await dialog.getByRole('button', { name: '关闭回收站' }).click();
    await expect(trigger).toBeFocused();
  });
}
for (const width of [375, 1024, 1440])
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
    const workbenchWidth = (await page.locator('.capture-workbench-container').boundingBox())!.width;
    await expect(page.locator('.capture-workbench-stream > .capture-inbox'))[
      workbenchWidth <= 720 ? 'toBeHidden' : 'toBeVisible'
    ]();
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
  await page.setViewportSize({ width: 1440, height: 900 });
  const trash = async () => {
    const action = page.getByRole('button', { name: '移入回收站', exact: true });
    if (!(await action.isVisible())) await page.getByLabel('更多操作', { exact: true }).click();
    await action.click();
  };
  await page.goto('/captures');
  const link = page.getByRole('link', { name: '打开卡片：设计参考 0', exact: true });
  await link.click();
  state.setFailTrash(true);
  await trash();
  await expect(page.getByText('操作尚未完成，请重试。')).toBeVisible();
  await expect(link).toBeVisible();
  state.setFailTrash(false);
  await trash();
  await expect(page.getByRole('button', { name: '撤销移入回收站' })).toBeVisible();
  await expect(link).toHaveCount(0);
  await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
  await page.getByRole('button', { name: '撤销移入回收站' }).click();
  await expect(link).toBeVisible();
  await link.click();
  await trash();
  await expect(page.getByRole('button', { name: '撤销移入回收站' })).toBeVisible();
  await expect(page.getByRole('button', { name: '撤销移入回收站' })).toBeHidden({ timeout: 7000 });
  await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
  await page.getByRole('button', { name: '设置与帮助', exact: true }).click();
  await page.getByRole('menuitem', { name: '回收站', exact: true }).click();
  const recycle = page.getByRole('dialog', { name: '回收站', exact: true });
  await recycle.getByRole('button', { name: '收集', exact: true }).click();
  await expect(recycle.getByText('设计参考 0', { exact: true })).toBeVisible();
  await expect(recycle.getByRole('button', { name: /永久删除/ })).toHaveCount(0);
  await recycle.getByRole('button', { name: '恢复收集设计参考 0', exact: true }).click();
  await expect(recycle.getByText('设计参考 0', { exact: true })).toHaveCount(0);
  await recycle.getByRole('button', { name: '关闭回收站', exact: true }).click();
  await expect(link).toBeVisible();
});
test('legacy q/type deep links and reduced motion remain accessible without scroll locks', async ({
  page,
}, testInfo) => {
  await fixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/captures/capture-1?q=设计&type=link');
  await expect(page.getByRole('heading', { name: '设计参考 1', level: 1 })).toBeFocused();
  expect(
    await page.locator('.capture-detail').evaluate(node =>
      node.getAnimations().some(animation => {
        const effect = animation.effect;
        return (
          effect instanceof KeyframeEffect &&
          effect.getKeyframes().some(frame => frame.transform !== undefined && frame.transform !== 'none')
        );
      }),
    ),
  ).toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
  await page.screenshot({ path: testInfo.outputPath('capture-detail-dark.png') });
  await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('kind')).toBe('link');
  expect(new URL(page.url()).searchParams.get('query')).toBe('设计');
});

test('undoing A while editing B retains B input and writes only B', async ({ page }) => {
  const state = await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/captures');
  await page.getByRole('link', { name: '打开卡片：设计参考 0', exact: true }).click();
  await page.getByLabel('更多操作', { exact: true }).click();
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
    if (!(await page.getByRole('menuitem', { name: '退出登录', exact: true }).isVisible()))
      await page.getByRole('button', { name: '设置与帮助' }).click();
    await page.getByRole('menuitem', { name: '退出登录', exact: true }).click();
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
  await page.getByRole('button', { name: '仍然离开', exact: true }).click();
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
  await expect.poll(() => state.logoutCalls()).toBe(1);
});

for (const width of [375, 1024])
  test(`${width}px reviewed capture conversion traps focus, protects departure and retains source`, async ({
    page,
  }, testInfo) => {
    await fixture(page);
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/captures/capture-0');
    await page.getByRole('button', { name: '整理成页面', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '整理成页面' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('页面标题').fill('整理后的参考');
    await dialog.getByRole('combobox', { name: '目标父页面' }).click();
    await dialog.getByRole('option', { name: '已有页面一', exact: true }).click();
    await dialog.getByRole('button', { name: '生成预览', exact: true }).click();
    await expect(dialog.getByText('保留完整的收集内容。', { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('dialog', { name: '整理设置尚未保存' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '继续整理' }).click();
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`capture-document-${width}.png`) });
    await dialog.getByRole('button', { name: '创建页面', exact: true }).click();
    await expect(dialog.getByRole('link', { name: '打开新页面' })).toHaveAttribute('href', '/documents/new-page');
    await dialog.getByRole('button', { name: '关闭整理窗口' }).click();
    await expect(page.getByRole('heading', { name: '设计参考 0', exact: true, level: 1 })).toBeVisible();
    await page.getByRole('button', { name: '关联已有页面' }).click();
    const linkDialog = page.getByRole('dialog', { name: '关联页面' });
    await linkDialog.getByLabel('已有页面一').check();
    await linkDialog.getByLabel('已有页面二').check();
    await linkDialog.getByRole('button', { name: '关联 2 个页面' }).click();
    await expect(linkDialog).not.toBeVisible();
    await expect(page.locator('.capture-detail').getByRole('link', { name: '已有页面一' })).toBeVisible();
    await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
    const revealFilters = page.getByRole('button', { name: '展开整理筛选' });
    if (await revealFilters.isVisible()) await revealFilters.click();
    await page.getByRole('button', { name: '已整理', exact: true }).click();
    await expect(page.locator('[data-capture-id="capture-0"]').getByText('已生成 1 页 · 已关联 3 页')).toBeVisible();
  });

for (const width of [375, 768, 1024, 1440, 812])
  for (const theme of ['light', 'dark'] as const)
    test(`${width}px ${theme} capture visual matrix and 200 percent text`, async ({ page }, testInfo) => {
      const state = await fixture(page);
      await page.setViewportSize({ width, height: width === 812 ? 375 : 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/captures');
      await page.locator('html').evaluate((node, value) => node.setAttribute('data-theme', value), theme);
      const first = page.getByRole('link', { name: '打开卡片：设计参考 0', exact: true });
      await expect(first).toBeVisible();
      const before = await first.boundingBox();
      state.captures[0]!.previewStatus = 'unavailable';
      state.captures.unshift({ ...state.captures[0]!, id: 'capture-99', displayTitle: '新收集内容' });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.getByRole('button', { name: '有新内容，点击刷新' })).toBeVisible();
      expect(await first.boundingBox()).toEqual(before);
      await expect(page.getByRole('link', { name: '打开卡片：新收集内容', exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const smallActions = await page.locator('.capture-inbox button').evaluateAll(nodes =>
        nodes
          .filter(node => {
            const r = node.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44);
          })
          .map(node => node.textContent),
      );
      expect(smallActions).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`matrix-${width}-${theme}.png`) });
      await first.focus();
      await first.press('Enter');
      await expect(page.getByRole('heading', { level: 1, name: '设计参考 0' })).toBeFocused();
      // Detail cache may still show its earlier ready preview until the public read
      // catches up with this fixture's unavailable state. Snapshot settled content.
      await expect(page.locator('.capture-detail').getByText('暂时没有预览，原始内容已保留。')).toBeVisible();
      await expect(page.locator('.capture-inbox').getByText('整理状态待确认', { exact: true })).toHaveCount(0);
      // Closed details can defer descendant style calculation in Chromium. Open
      // both disclosures so the zoom matrix measures their actual visible text.
      await page.locator('.capture-detail-more summary').click();
      await page.locator('.capture-original-section summary').click();
      const fontTargets = await page.locator('.capture-workbench').evaluate(node => {
        // Snapshot every computed size before changing any ancestor. The marker
        // exists only in this test DOM and lets polling detect React replacements.
        const sizes = [node, ...node.querySelectorAll<HTMLElement>('*')].map((element, index) => ({
          element: element as HTMLElement,
          id: String(index),
          before: Number.parseFloat(getComputedStyle(element).fontSize),
        }));
        for (const { element, id, before } of sizes) {
          element.setAttribute('data-test-text-zoom', id);
          element.style.fontSize = `${before * 2}px`;
        }
        return sizes.map(({ id, before, element }) => ({
          id,
          tag: element.tagName,
          text: element.textContent?.slice(0, 80),
          className: element.className,
          before,
          target: before * 2,
        }));
      });
      const measuredFonts = () =>
        page.locator('.capture-workbench').evaluate(node =>
          [node, ...node.querySelectorAll('[data-test-text-zoom]')].map(element => ({
            id: element.getAttribute('data-test-text-zoom'),
            actual: Number.parseFloat(getComputedStyle(element).fontSize),
          })),
        );
      const expectDoubleText = async () => {
        // A 0.05 CSS-pixel tolerance allows fractional computed values, never
        // accepts an unchanged 14/16/24px label/input/title as doubled text.
        await expect
          .poll(async () => {
            const actual = new Map((await measuredFonts()).map(item => [item.id, item.actual]));
            return fontTargets
              .filter(item => Math.abs((actual.get(item.id) ?? 0) - item.target) > 0.05)
              .map(item => ({ ...item, actual: actual.get(item.id) }));
          })
          .toEqual([]);
      };
      await expectDoubleText();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page.getByLabel('我的备注')).toBeVisible();
      await page.getByLabel('我的备注').fill('缩放后仍可编辑');
      await expect(page.getByLabel('我的备注')).toBeFocused();
      await expectDoubleText();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page.getByRole('button', { name: '保存修改' })).toBeVisible();
      const undersizedDetailActions = await page.locator('.capture-detail button').evaluateAll(nodes =>
        nodes
          .filter(node => {
            const rect = node.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
          })
          .map(node => node.textContent),
      );
      expect(undersizedDetailActions).toEqual([]);
      const measurementPath = testInfo.outputPath(`matrix-${width}-${theme}-text200-sizes.json`);
      await writeFile(
        measurementPath,
        JSON.stringify(
          { toleranceCssPixels: 0.05, targets: fontTargets, afterEditing: await measuredFonts() },
          null,
          2,
        ),
      );
      await testInfo.attach('text200-computed-sizes', { path: measurementPath, contentType: 'application/json' });
      await page.screenshot({ path: testInfo.outputPath(`matrix-${width}-${theme}-text200.png`) });
      expect(
        await page.locator('.capture-detail').evaluate(node =>
          node.getAnimations().some(animation => {
            const effect = animation.effect;
            return (
              effect instanceof KeyframeEffect &&
              effect.getKeyframes().some(frame => frame.transform !== undefined && frame.transform !== 'none')
            );
          }),
        ),
      ).toBe(false);
    });

test('native reload beforeunload guard retains dirty detail after dismissal', async ({ page }) => {
  await fixture(page);
  await page.goto('/captures/capture-0');
  await page.getByLabel('我的备注').fill('刷新前未保存的备注');
  const dialog = page.waitForEvent('dialog');
  const reloading = page.reload({ timeout: 3000 }).catch(() => undefined);
  const prompt = await dialog;
  expect(prompt.type()).toBe('beforeunload');
  await prompt.dismiss();
  await reloading;
  await expect(page.getByLabel('我的备注')).toHaveValue('刷新前未保存的备注');
});

test('delayed private image bytes fill the reserved card space without moving the list', async ({ page }) => {
  const state = await fixture(page);
  state.captures[0]!.kind = 'image';
  state.captures[0]!.assetIds = ['fixture-image'];
  let release!: () => void;
  const bytesReady = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/api/v1/assets/**', async route => {
    if (new URL(route.request().url()).pathname.endsWith('/access')) {
      await route.fulfill({
        json: {
          assets: [
            { id: 'fixture-image', url: '/api/v1/assets/fixture-image/content', expiresAt: '2099-01-01T00:00:00Z' },
          ],
        },
      });
      return;
    }
    await bytesReady;
    await route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  await page.goto('/captures');
  const card = page.locator('[data-capture-id="capture-0"]');
  await expect(card).toBeVisible();
  const before = await card.boundingBox();
  const next = await page.locator('[data-capture-id="capture-1"]').boundingBox();
  release();
  await expect
    .poll(() =>
      card.locator('img').evaluateAll(images => images.some(image => (image as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true);
  expect(await card.boundingBox()).toEqual(before);
  expect(await page.locator('[data-capture-id="capture-1"]').boundingBox()).toEqual(next);
});

for (const action of ['关联已有页面', '整理成页面'])
  test(`closed ${action} preserves detail logout guard`, async ({ page }) => {
    const state = await fixture(page);
    await page.goto('/captures/capture-0');
    await page.getByRole('button', { name: action, exact: true }).click();
    await page.getByRole('button', { name: '关闭整理窗口' }).click();
    await page.getByLabel('我的备注').fill('嵌套窗口关闭后的未保存修改');
    const logout = async () => {
      if (!(await page.getByRole('menuitem', { name: '退出登录', exact: true }).isVisible()))
        await page.getByRole('button', { name: '设置与帮助' }).click();
      await page.getByRole('menuitem', { name: '退出登录', exact: true }).click();
    };
    await logout();
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    expect(state.logoutCalls()).toBe(0);
    await expect(page.getByLabel('我的备注')).toHaveValue('嵌套窗口关闭后的未保存修改');
    await logout();
    await page.getByRole('button', { name: '仍然离开', exact: true }).click();
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
    await expect.poll(() => state.logoutCalls()).toBe(1);
  });

for (const width of [375, 1440])
  for (const scroll of [false, true])
    test(`${width}px remote empty page retains viewport at ${scroll ? 'scroll' : 'top'} until refresh`, async ({
      page,
    }, testInfo) => {
      const state = await fixture(page);
      await page.setViewportSize({ width, height: 812 });
      await page.goto('/captures?query=设计');
      await page.getByRole('button', { name: '加载更多' }).click();
      const anchor = page.getByRole('link', { name: `打开卡片：设计参考 ${scroll ? 25 : 0}`, exact: true });
      if (scroll) await anchor.scrollIntoViewIfNeeded();
      else {
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      }
      const before = await anchor.boundingBox();
      const scrollBefore = await page.evaluate(() => scrollY);
      state.captures.splice(0);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.getByRole('button', { name: '内容有更新，点击刷新' })).toBeAttached();
      expect(await anchor.boundingBox()).toEqual(before);
      expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
      expect(await page.locator('.capture-card').count()).toBe(40);
      await page.screenshot({ path: testInfo.outputPath(`remote-removal-${width}-${scroll ? 'scroll' : 'top'}.png`) });
      await page.getByRole('button', { name: '内容有更新，点击刷新' }).click();
      await expect(page.locator('.capture-card')).toHaveCount(0);
      const emptyState = page.locator('.capture-empty');
      await expect(emptyState.getByText('没有未整理的卡片', { exact: true })).toBeVisible();
      await expect(emptyState.getByRole('button', { name: '查看已整理', exact: true })).toBeVisible();
    });

for (const recovery of ['reupload', 'text-only'])
  test(`expired attachment ${recovery} survives draft reopen and retires rejected operation`, async ({ page }) => {
    const state = await fixture(page);
    const uploads: string[] = [];
    const submissions: { clientOperationId: string; assetIds: string[] }[] = [];
    await page.route('**/api/v1/assets**', async route => {
      if (new URL(route.request().url()).pathname.endsWith('/config'))
        return route.fulfill({ json: { directUpload: false } });
      const id = `00000000-0000-4000-8000-00000000000${uploads.length + 1}`;
      expect(route.request().postDataBuffer()?.includes(Buffer.from('fixture-image-bytes'))).toBe(true);
      uploads.push(id);
      await route.fulfill({
        json: {
          id,
          filename: 'reference.png',
          mimeType: 'image/png',
          size: 19,
          sha256: 'a'.repeat(64),
          createdAt: '2026-09-13T00:00:00Z',
        },
      });
    });
    await page.route('**/api/v1/captures', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      submissions.push(route.request().postDataJSON());
      if (submissions.length === 1)
        return route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          body: JSON.stringify({ type: 'about:blank', status: 404, title: 'Asset not found', code: 'ASSET_NOT_FOUND' }),
        });
      state.captures.unshift({
        ...state.captures[0]!,
        id: 'capture-41',
        displayTitle: '附件恢复记录',
        assetIds: submissions[1]!.assetIds,
      });
      await route.fulfill({
        json: {
          captureId: 'capture-41',
          revision: 1,
          previewStatus: 'not_requested',
          duplicateUrl: false,
          webPath: '/captures/capture-41',
        },
      });
    });
    await page.goto('/captures');
    await page.getByRole('button', { name: '新建收集', exact: true }).click();
    await page.getByLabel('收集内容').fill('附件恢复记录');
    await page.getByRole('button', { name: '标题、备注与图片', exact: true }).click();
    await page
      .getByLabel('添加图片')
      .setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: Buffer.from('fixture-image-bytes') });
    await expect(page.getByText('已上传 1 张图片')).toBeVisible();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText(/附件已失效，可重新上传/)).toBeVisible();
    await page.getByRole('button', { name: '关闭收集' }).click();
    await page.getByRole('button', { name: '保留草稿并关闭', exact: true }).click();
    await page.getByRole('button', { name: '新建收集', exact: true }).click();
    await expect(page.getByLabel('收集内容')).toHaveValue('附件恢复记录');
    if (recovery === 'reupload') {
      await page.getByRole('button', { name: '重试上传' }).click();
      await expect(page.getByText('已上传 1 张图片')).toBeVisible();
      await page.getByRole('button', { name: '保存', exact: true }).click();
    } else await page.getByRole('button', { name: '仅保存文字和链接' }).click();
    await expect(page.getByText('内容已放进收集箱')).toBeVisible();
    expect(submissions).toHaveLength(2);
    expect(submissions[1]!.clientOperationId).not.toBe(submissions[0]!.clientOperationId);
    expect(submissions[1]!.assetIds).toEqual(recovery === 'reupload' ? [uploads[1]] : []);
    expect(uploads).toHaveLength(recovery === 'reupload' ? 2 : 1);
    await page.getByRole('button', { name: '关闭收集' }).click();
    await page.getByRole('button', { name: '新建收集', exact: true }).click();
    await expect(page.getByLabel('收集内容')).toHaveValue('');
    await expect(page.getByRole('button', { name: '重试保存' })).toHaveCount(0);
  });

for (const recovery of ['replace', 'text-only'])
  test(`mixed legacy attachments require explicit ${recovery} after other upload and browser reload`, async ({
    page,
  }, testInfo) => {
    await fixture(page);
    await page.setViewportSize({ width: 375, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const legacy = ['legacy-without-file-1', 'legacy-without-file-2'];
    const submissions: { clientOperationId: string; assetIds: string[] }[] = [];
    let uploads = 0;
    await page.route('**/api/v1/assets**', async route => {
      if (new URL(route.request().url()).pathname.endsWith('/config'))
        return route.fulfill({ json: { directUpload: false } });
      await route.fulfill({
        json: {
          id: `fresh-${++uploads}`,
          filename: 'new.png',
          mimeType: 'image/png',
          size: 5,
          sha256: 'a'.repeat(64),
          createdAt: '2026-09-13T00:00:00Z',
        },
      });
    });
    await page.route('**/api/v1/captures', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      submissions.push(route.request().postDataJSON());
      if (submissions.length === 1)
        return route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          body: JSON.stringify({ status: 404, code: 'ASSET_NOT_FOUND' }),
        });
      await route.fulfill({
        json: {
          captureId: 'capture-0',
          revision: 1,
          previewStatus: 'not_requested',
          duplicateUrl: false,
          webPath: '/captures/capture-0',
        },
      });
    });
    await page.goto('/captures');
    await page.getByRole('button', { name: '新建收集', exact: true }).click();
    await expect(page.getByLabel('收集内容')).toBeVisible();
    await page.getByRole('button', { name: '关闭收集' }).click();
    // Seed an owned draft with the historical attachment shape in the real database.
    // Unowned historical rows are separately verified to remain inaccessible.
    await page.evaluate(async ids => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('dontskb-capture-drafts');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('drafts', 'readwrite');
          tx.objectStore('drafts').put({
            schemaVersion: 1,
            owner: { userId: 'fixture-actor', workspaceId: 'fixture-workspace' },
            id: crypto.randomUUID(),
            clientOperationId: crypto.randomUUID(),
            rawText: '混合旧附件',
            userTitle: '',
            note: '',
            assetIds: ids,
            uploads: [],
            updatedAt: Date.now(),
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
      });
    }, legacy);
    await page.getByRole('button', { name: '新建收集', exact: true }).click();
    await page
      .getByLabel('添加图片')
      .setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: Buffer.from('new image') });
    await expect(page.getByText('已上传 3 张图片')).toBeVisible();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByRole('button', { name: /移除失效附件/ })).toHaveCount(2);
    await page.getByRole('button', { name: '重试上传' }).click();
    await expect(page.getByText('已上传 1 张图片')).toBeVisible();
    await expect(page.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '关闭收集' }).click();
    await page.getByRole('button', { name: '保留草稿并关闭', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '收集', exact: true })).not.toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: '新建收集', exact: true }).click();
    await expect(page.getByText('已上传 1 张图片')).toBeVisible();
    await expect(page.getByRole('button', { name: /移除失效附件/ })).toHaveCount(2);
    await expect(page.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
    expect(submissions).toHaveLength(1);
    expect(await page.locator('.capture-composer').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`mixed-legacy-${recovery}.png`) });
    if (recovery === 'replace') {
      for (let index = 0; index < 2; index++) {
        await page
          .getByLabel(/选择图片替换失效附件/)
          .first()
          .setInputFiles({
            name: `replacement-${index}.png`,
            mimeType: 'image/png',
            buffer: Buffer.from('explicit replacement'),
          });
        await expect(page.getByText(`已上传 ${index + 2} 张图片`)).toBeVisible();
        if (index === 0) await expect(page.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
      }
      await page.getByRole('button', { name: '保存', exact: true }).click();
    } else await page.getByRole('button', { name: '仅保存文字和链接' }).click();
    await expect(page.getByText('内容已放进收集箱')).toBeVisible();
    expect(submissions).toHaveLength(2);
    expect(submissions[0]!.assetIds).toEqual([...legacy, 'fresh-1']);
    expect(submissions[1]!.assetIds).toEqual(recovery === 'replace' ? ['fresh-2', 'fresh-3', 'fresh-4'] : []);
    expect(submissions[1]!.clientOperationId).not.toBe(submissions[0]!.clientOperationId);
    await page.getByRole('button', { name: '关闭收集' }).click();
    await page.getByRole('button', { name: '新建收集', exact: true }).click();
    await expect(page.getByLabel('收集内容')).toHaveValue('');
    await expect(page.getByRole('button', { name: /移除失效附件/ })).toHaveCount(0);
  });

test('desktop capture detail opens beside the list and mobile detail replaces it', async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/captures');
  await page.getByRole('link', { name: '打开卡片：设计参考 0', exact: true }).click();
  const detail = page.locator('.capture-detail');
  const inbox = page.locator('.capture-workbench-stream > .capture-inbox');
  await expect(detail).toBeInViewport();
  await expect(inbox).toBeVisible();
  await expect
    .poll(async () => {
      const listBox = await inbox.boundingBox();
      const detailBox = await detail.boundingBox();
      return Boolean(listBox && detailBox && detailBox.x >= listBox.x + listBox.width);
    })
    .toBe(true);
  const filters = page.getByRole('navigation', { name: '收集整理筛选' });
  await expect(filters).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(inbox).toBeHidden();
  await expect(detail).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Escape from a BeUI collection filter restores its trigger without stealing outside-click focus', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/captures');
  const trigger = page.getByRole('combobox', { name: '按类型筛选' });
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  const search = page.getByRole('searchbox', { name: '搜索收集' });
  await search.click();
  await expect(search).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('preview completion without an image keeps the card and following row stable', async ({ page }) => {
  const state = await fixture(page);
  state.captures[0]!.previewStatus = 'pending';
  await page.goto('/captures');
  const card = page.locator('[data-capture-id="capture-0"]');
  const next = page.locator('[data-capture-id="capture-1"]');
  await expect(card.getByTestId('capture-media')).toHaveCount(0);
  await expect(card.getByText('正在补齐预览')).toBeVisible();
  const before = await card.boundingBox();
  const nextBefore = await next.boundingBox();
  state.captures[0]!.previewStatus = 'ready';
  state.captures[0]!.revision++;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(card.getByTestId('capture-media')).toHaveCount(0);
  await expect(card.getByText('正在补齐预览')).toHaveCount(0);
  expect(await card.boundingBox()).toEqual(before);
  expect(await next.boundingBox()).toEqual(nextBefore);
});

test('server organization filter spans collection pages without per-card detail reads', async ({ page }) => {
  const detailReads: string[] = [];
  page.on('request', request => {
    if (/\/api\/v1\/captures\/capture-\d+$/.test(new URL(request.url()).pathname)) detailReads.push(request.url());
  });
  const state = await fixture(page);
  state.captures[0]!.documentLinks = [{ documentId: 'page-1', title: '已有页面一', status: 'active' }];
  state.captures[0]!.organizationState = 'organized';
  await page.goto('/captures');
  const inbox = page.locator('.capture-inbox');
  await page.getByRole('button', { name: '已整理', exact: true }).click();
  await expect(inbox.getByText('已关联 1 页')).toBeVisible();
  await expect(inbox.getByRole('heading', { name: '最近收集' })).toHaveCount(0);
  await page.getByRole('button', { name: '未整理', exact: true }).click();
  await expect(page).toHaveURL(/organizationState=pending/);
  await expect(inbox.locator('[data-capture-id="capture-0"]')).toHaveCount(0);
  await expect(inbox.locator('.capture-card')).toHaveCount(20);
  await inbox.getByRole('button', { name: '加载更多' }).click();
  await expect(inbox.locator('.capture-card')).toHaveCount(39);
  expect(detailReads).toHaveLength(0);
  await inbox.getByRole('link', { name: '整理卡片：设计参考 1', exact: true }).click();
  await expect(page.locator('.capture-detail').getByRole('button', { name: '整理成页面', exact: true })).toBeVisible();
});

test('mobile capture detail replaces stale saved feedback when the user edits again', async ({ page }) => {
  const state = await fixture(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/captures/capture-0');
  const note = page.getByLabel('我的备注');
  await note.fill('第一次修改');
  await expect(page.getByText('有修改尚未保存')).toBeVisible();
  await page.getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(page.getByText('修改已保存')).toBeVisible();
  expect(state.captures[0]!.note).toBe('第一次修改');
  await note.fill('继续编辑尚未保存');
  await expect(page.getByText('有修改尚未保存')).toBeVisible();
  await expect(page.getByText('修改已保存')).toHaveCount(0);
  await page.getByRole('button', { name: '取消修改', exact: true }).click();
  await expect(note).toHaveValue('第一次修改');
  await expect(page.getByText('修改已保存')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '../../.data/ux-captures/mobile-detail.png', fullPage: true });
});
