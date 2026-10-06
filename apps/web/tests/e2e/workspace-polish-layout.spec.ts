import { expect, test } from '@playwright/test';
import type { PreferenceResponse } from '../../src/app/account-preferences';
import { enterEditMode } from './support/edit-mode';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory fixtures.');

test('view mode remains usable without horizontal overflow on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode&code-reading');

  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await editor.evaluate(node => {
    node.dataset.modeIdentity = 'stable';
  });
  const firstParagraph = editor.locator('p').first();
  await firstParagraph.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const selectedText = await page.evaluate(() => window.getSelection()?.toString());
  await page.evaluate(() => window.scrollTo(0, 300));
  const headerBottom = await page.locator('.workspace-topbar').evaluate(el => el.getBoundingClientRect().bottom);
  const anchorBefore = (await firstParagraph.boundingBox())!.y - headerBottom;
  const more = page.getByLabel('更多页面操作');
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await more.click();
  await page.getByRole('button', { name: '完成编辑，返回浏览', exact: true }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await expect(editor).toHaveAttribute('data-mode-identity', 'stable');
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(selectedText);
  await expect
    .poll(async () => {
      const bottom = await page.locator('.workspace-topbar').evaluate(el => el.getBoundingClientRect().bottom);
      return (await firstParagraph.boundingBox())!.y - bottom;
    })
    .toBeCloseTo(anchorBefore, 0);
  await expect(page.getByRole('group', { name: '编辑工具栏' })).toHaveCount(0);
  await expect(page.getByText('插入', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '交互检查' })).toBeVisible();
  await expect(more).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await enterEditMode(page);
  const toolbar = page.getByRole('group', { name: '编辑工具栏' });
  await toolbar.locator('summary').filter({ hasText: '插入' }).click();
  await expect(toolbar.getByRole('button', { name: '插入图片', exact: true })).toBeVisible();
  await more.click();
  await page.getByRole('button', { name: '完成编辑，返回浏览', exact: true }).click();
  await expect(page.getByText('插入', { exact: true })).toHaveCount(0);

  await more.click();
  await page.getByRole('button', { name: '编辑页面', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect(editor).toHaveAttribute('data-mode-identity', 'stable');
  await expect(page.getByRole('group', { name: '编辑工具栏' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('交互检查');
});

test('wide reading follows the settings preference across tabs and persists the choice', async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 1200 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?blocks');

  const canvas = page.locator('.writing-canvas');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await editor.evaluate(node => {
    node.dataset.widthIdentity = 'stable';
  });
  const standard = await canvas.boundingBox();
  expect(standard!.width).toBeLessThanOrEqual(900);

  const settings = await page.context().newPage();
  let preferences: PreferenceResponse = {
    userId: 'fixture-user',
    theme: 'system',
    readingFont: 'sans',
    readingWidth: 'standard',
    updatedAt: '2026-10-06T00:00:00Z',
  };
  await settings.addInitScript(() => {
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({
        refreshToken: 'fixture-only',
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      }),
    );
  });
  await settings.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/refresh')) {
      await route.fulfill({
        json: {
          tokenType: 'Bearer',
          accessToken: 'fixture-only',
          expiresIn: 900,
          refreshToken: 'fixture-only',
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        },
      });
    } else if (path.endsWith('/auth/me')) {
      await route.fulfill({ json: { userId: 'fixture-user', workspaceId: 'fixture-workspace' } });
    } else if (path.endsWith('/settings/preferences')) {
      if (route.request().method() === 'PATCH') {
        preferences = { ...preferences, ...route.request().postDataJSON(), updatedAt: new Date().toISOString() };
      }
      await route.fulfill({ json: preferences });
    } else if (path.endsWith('/settings')) {
      await route.fulfill({
        json: {
          encryptionAvailable: true,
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
        },
      });
    } else await route.fulfill({ json: { items: [] } });
  });
  await settings.setViewportSize({ width: 375, height: 900 });
  await settings.goto('/settings');
  await expect(settings.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  const categories = settings.getByRole('navigation', { name: '设置分类' });
  for (const name of ['通用', 'AI 与助手', '数据管理', '连接与授权']) {
    await expect(categories.getByRole('button', { name, exact: true })).toBeInViewport();
  }
  await settings.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const name of ['通用', 'AI 与助手', '数据管理', '连接与授权']) {
    await expect(categories.getByRole('button', { name, exact: true })).toBeInViewport();
  }
  await settings.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });
  await settings.getByRole('button', { name: '宽版', exact: true }).click();
  await expect(settings.getByRole('button', { name: '宽版', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(settings.getByRole('status', { name: '账号偏好保存状态' })).toContainText('偏好已保存到账号');
  expect(preferences.readingWidth).toBe('wide');
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeGreaterThan(1900);
  await expect
    .poll(async () => (await editor.locator(':scope > p').first().boundingBox())?.width ?? 0)
    .toBeGreaterThan(1500);
  await expect
    .poll(async () => (await editor.locator('.code-block').first().boundingBox())?.width ?? 0)
    .toBeGreaterThan(1500);
  await expect
    .poll(async () => (await editor.locator('.asset-image').first().boundingBox())?.width ?? 0)
    .toBeGreaterThan(1500);

  const beforeDetails = (await canvas.boundingBox())!.width;
  await page.getByRole('button', { name: '展开页面详情' }).click();
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? beforeDetails).toBeLessThan(beforeDetails - 220);
  const beforePages = (await canvas.boundingBox())!.width;
  await page.getByRole('button', { name: '收起页面列表' }).click();
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? beforePages).toBeGreaterThan(beforePages + 180);
  await expect(editor).toHaveAttribute('data-width-identity', 'stable');

  await page.reload();
  await expect(page.locator('.writing-canvas')).toHaveAttribute('data-reading-width', 'wide');
  await expect
    .poll(async () => (await page.locator('.writing-canvas').boundingBox())?.width ?? 0)
    .toBeGreaterThan(1900);
  await settings.getByRole('button', { name: '标准', exact: true }).click();
  await expect
    .poll(async () => (await page.locator('.writing-canvas').boundingBox())?.width ?? 1000)
    .toBeLessThanOrEqual(900);
});

for (const width of [1600, 390]) {
  test(`account actions remain accessible without occupying the document header at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    const trigger = page.getByRole('button', { name: '设置与帮助' });
    await expect(page.locator('.workspace-topbar').getByRole('menuitem', { name: '退出登录' })).toHaveCount(0);
    await trigger.click();
    const logout = page.getByRole('menuitem', { name: '退出登录' });
    await expect(page.locator('.account-popover')).toContainText('退出登录');
    await expect
      .poll(() => page.locator('.account-popover').evaluate(element => element.contains(document.activeElement)))
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(logout).toHaveCount(0);
    if (width > 719) await page.getByRole('button', { name: '收起页面列表' }).click();
    await page.getByRole('button', { name: '设置与帮助' }).click();
    await expect(logout).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(logout).toHaveCount(0);
  });

  test(`image viewer supports zoom, fit, Escape and restores focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?blocks');
    const trigger = page.getByRole('button', { name: '查看原图', exact: true }).first();
    await trigger.click();
    const viewer = page.getByRole('dialog', { name: '示例图片.svg', exact: true });
    await expect(viewer).toBeVisible();
    const media = viewer.getByRole('img');
    await expect(media).toHaveAttribute('crossorigin', 'anonymous');
    await expect(media).toHaveAttribute('referrerpolicy', 'no-referrer');
    await viewer.getByRole('button', { name: '原始大小' }).click();
    await expect(viewer.getByLabel('缩放比例')).toHaveText('100%');
    const canvas = viewer.getByLabel('图片画布，可滚动查看');
    const gesture = await canvas.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      const init = {
        bubbles: true,
        cancelable: true,
        clientX: bounds.left + bounds.width / 2,
        clientY: bounds.top + bounds.height / 2,
        deltaY: -100,
      };
      return {
        zoomPrevented: !node.dispatchEvent(new WheelEvent('wheel', { ...init, ctrlKey: true })),
        plainPrevented: !node.dispatchEvent(new WheelEvent('wheel', init)),
      };
    });
    expect(gesture).toEqual({ zoomPrevented: true, plainPrevented: false });
    await expect(viewer.getByLabel('缩放比例')).not.toHaveText('100%');
    await viewer.getByRole('button', { name: '原始大小' }).click();
    await viewer.getByRole('button', { name: '放大', exact: true }).click();
    await expect(viewer.getByLabel('缩放比例')).toHaveText('125%');
    await viewer.getByRole('button', { name: '适应窗口' }).click();
    await expect.poll(async () => (await media.boundingBox())!.width).toBeLessThan(width);
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(
      page.getByRole('textbox', { name: '正文编辑器', exact: true }).locator('[data-blockid="image"]'),
    ).toHaveCount(1);
  });
}

test('Mermaid uses the same viewer while retaining editable source', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid');
  const diagram = page.locator('.mermaid-preview img').first();
  await expect(diagram).toBeVisible();
  const sourceButton = page.getByRole('button', { name: '查看源码', exact: true }).first();
  expect(await sourceButton.evaluate(node => getComputedStyle(node).transitionDuration)).not.toBe('0s');
  await sourceButton.click();
  await expect(page.locator('.code-block pre').first()).toBeVisible();
  await page.getByRole('button', { name: '查看图表', exact: true }).first().click();
  await expect(diagram).toBeVisible();
  const trigger = page.getByRole('button', { name: '放大查看：Mermaid 图表', exact: true }).first();
  // Click the image descendant, which must not move the editor cursor back into hidden source.
  await diagram.click();
  const viewer = page.getByRole('dialog', { name: 'Mermaid 图表', exact: true });
  await expect(viewer.getByRole('img')).toBeVisible();
  await expect(sourceButton).toHaveAttribute('aria-pressed', 'false');
  await viewer.getByRole('button', { name: '关闭查看器' }).click();
  await expect(viewer).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await expect(viewer.getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await sourceButton.click();
  await expect(page.locator('.code-block pre').first()).toBeVisible();
});

test('outline indicates the heading reached and updates after scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
  const outlineSwitch = page.getByRole('button', { name: '展开页面详情', exact: true });
  expect(await outlineSwitch.evaluate(node => getComputedStyle(node).transitionDuration)).not.toBe('0s');
  await outlineSwitch.click();
  await page.getByRole('tab', { name: '目录', exact: true }).click();
  const panel = page.getByRole('navigation', { name: '本文目录' });
  const heading = panel.getByRole('button', { name: '章节 8', exact: true });
  await heading.click();
  const target = page.getByRole('textbox', { name: '正文编辑器', exact: true }).getByRole('heading', {
    name: '章节 8',
  });
  await expect
    .poll(async () => {
      const targetBox = await target.boundingBox();
      const headerBox = await page.locator('.workspace-topbar').boundingBox();
      return targetBox !== null && headerBox !== null && targetBox.y >= headerBox.y + headerBox.height;
    })
    .toBe(true);
  const beforeScroll = (await target.boundingBox())!.y;
  await page.getByRole('textbox', { name: '正文编辑器', exact: true }).hover();
  await page.mouse.wheel(0, 3000);
  await expect.poll(async () => (await target.boundingBox())?.y ?? beforeScroll).toBeLessThan(beforeScroll);
  await expect(page.getByRole('tab', { name: '目录', exact: true })).toBeInViewport();
});

test('breadcrumb exposes the real ancestor path and navigates without losing the current title', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 850 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?breadcrumbs');
  const path = page.getByRole('navigation', { name: '当前位置' });
  await expect(path.getByText('原页面', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '原页面', exact: true })).toBeVisible();
  await expect(path.getByRole('button', { name: '上级页面 3' })).toBeVisible();
  await path.getByText('…', { exact: true }).click();
  await path.getByRole('button', { name: '上级页面 1' }).click();
  // Breadcrumb navigation lands in browse mode; wait for the target page, then switch explicitly.
  await expect(page.getByRole('heading', { name: '上级页面 1' })).toBeVisible();
  await enterEditMode(page);
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('上级页面 1');
  await expect(path.getByText('上级页面 1', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1600);
});
