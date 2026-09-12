import { expect, test } from '@playwright/test';
import { enterEditMode } from './support/edit-mode';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory fixtures.');

test('view mode remains usable without horizontal overflow on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode');

  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(page.getByRole('button', { name: '编辑', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '浏览', exact: true }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await expect(page.getByRole('heading', { name: '交互检查' })).toBeVisible();
  await expect(page.getByRole('button', { name: '编辑', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('交互检查');
});

for (const width of [1600, 390]) {
  test(`account actions remain accessible without occupying the document header at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const trigger = page.getByRole('button', { name: '账号菜单' });
    await expect(page.locator('.workspace-topbar').getByRole('button', { name: '退出登录' })).toHaveCount(0);
    await trigger.click();
    const logout = page.getByRole('button', { name: '退出登录' });
    await expect(logout).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(logout).toHaveCount(0);
    if (width > 719) await page.getByRole('button', { name: '收起页面列表' }).click();
    await page.getByRole('button', { name: '账号菜单' }).click();
    await expect(logout).toBeInViewport();
    await page.getByRole('textbox', { name: '页面标题' }).click();
    await expect(logout).toHaveCount(0);
  });

  test(`image viewer supports zoom, fit, Escape and restores focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?blocks');
    const trigger = page.getByRole('button', { name: '放大查看：示例图片.svg', exact: true });
    await trigger.click();
    const viewer = page.getByRole('dialog', { name: '示例图片.svg', exact: true });
    await expect(viewer).toBeVisible();
    const media = viewer.getByRole('img');
    await expect(media).toHaveAttribute('crossorigin', 'anonymous');
    await expect(media).toHaveAttribute('referrerpolicy', 'no-referrer');
    await viewer.getByRole('button', { name: '原始大小' }).click();
    await expect(viewer.getByLabel('缩放比例')).toHaveText('100%');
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
  const trigger = page.getByRole('button', { name: '放大查看：Mermaid 图表', exact: true }).first();
  await trigger.click();
  const viewer = page.getByRole('dialog', { name: 'Mermaid 图表', exact: true });
  await expect(viewer.getByRole('img')).toBeVisible();
  await viewer.getByRole('button', { name: '关闭查看器' }).click();
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('button', { name: '查看源码', exact: true }).first()).toBeVisible();
});

test('outline indicates the heading reached and updates after scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
  const panel = page.getByRole('complementary', { name: '页面详情' });
  const heading = panel.getByRole('button', { name: '章节 8', exact: true });
  await heading.click();
  await expect(heading).toHaveAttribute('aria-current', 'location');
  await page.getByRole('textbox', { name: '正文编辑器', exact: true }).hover();
  await page.mouse.wheel(0, 3000);
  await expect(heading).not.toHaveAttribute('aria-current', 'location');
  await expect(panel.locator('[aria-current="location"]')).toHaveCount(1);
  await expect(page.locator('.workspace-topbar').getByRole('button', { name: '收起页面详情' })).toBeInViewport();
});

test('breadcrumb exposes the real ancestor path and navigates without losing the current title', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?breadcrumbs');
  const path = page.getByRole('navigation', { name: '当前位置' });
  await expect(path.locator('[aria-current="page"]')).toHaveText('原页面');
  await expect(path.getByRole('button', { name: '上级页面 3' })).toBeVisible();
  await path.getByText('…', { exact: true }).click();
  await path.getByRole('button', { name: '上级页面 1' }).click();
  // Breadcrumb navigation lands in browse mode; wait for the target page, then switch explicitly.
  await expect(page.getByRole('heading', { name: '上级页面 1' })).toBeVisible();
  await enterEditMode(page);
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('上级页面 1');
  await expect(path.locator('[aria-current="page"]')).toHaveText('上级页面 1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
