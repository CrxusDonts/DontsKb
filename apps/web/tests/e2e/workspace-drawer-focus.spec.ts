import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory fixtures.');

for (const drawer of [
  { trigger: '展开页面列表', selector: '.page-tree' },
  { trigger: '展开页面详情', selector: '.context-panel' },
]) {
  test(`${drawer.trigger} contains mobile keyboard focus and restores its trigger`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode');
    if (drawer.selector === '.context-panel') await page.getByLabel('更多页面操作').click();
    const trigger = page.getByRole('button', { name: drawer.trigger, exact: true });
    await trigger.click();
    const panel = page.locator(drawer.selector);
    await expect.poll(() => panel.evaluate(node => node.contains(document.activeElement))).toBe(true);
    await expect(page.locator('.workspace-main')).toHaveAttribute('inert', '');
    for (let index = 0; index < 20; index++) {
      await page.keyboard.press(index < 10 ? 'Tab' : 'Shift+Tab');
      expect(await panel.evaluate(node => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(drawer.selector === '.context-panel' ? page.getByLabel('更多页面操作') : trigger).toBeFocused();
    await expect(page.locator('.workspace-main')).not.toHaveAttribute('inert', '');
    if (drawer.selector === '.context-panel') await page.getByLabel('更多页面操作').click();
    await trigger.click();
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect(page.locator('.workspace-main')).not.toHaveAttribute('inert', '');
    await expect(page.locator(`${drawer.selector}[aria-modal="true"]`)).toHaveCount(0);
  });
}

test('drawer permits nested search and blocks background scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode&code-reading');
  await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
  const search = page.getByRole('button', { name: '搜索页面', exact: true });
  await search.click();
  await expect(page.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  await expect(page.locator('.page-tree')).toHaveAttribute('aria-modal', 'true');
  const initialScroll = await page.evaluate(() => window.scrollY);
  await page.mouse.move(370, 600);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(initialScroll);
  await page.locator('.workspace-drawer-backdrop').click({ position: { x: 370, y: 600 } });
  await expect(page.getByRole('button', { name: '展开页面列表', exact: true })).toBeFocused();
});

test('touch account trigger has a 44px target', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.goto(`${process.env.E2E_BASE_URL}/tests/e2e/fixtures/editor-controls.html?view-mode`);
  await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
  const target = page.locator('.page-tree .account-trigger');
  const box = await target.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await context.close();
});

test('short viewport with doubled text keeps the utilities menu inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode');
  await page.getByRole('button', { name: '设置与帮助', exact: true }).click();
  const menu = page.getByRole('menu', { name: '工作区工具' });
  await menu.getByRole('menuitem', { name: '设置', exact: true }).press('End');
  const logout = menu.getByRole('menuitem', { name: '退出登录', exact: true });
  await expect(logout).toBeFocused();
  const box = await menu.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(400);
  expect(
    await logout.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.right - 8, rect.y + rect.height / 2));
    }),
  ).toBe(true);
});

for (const width of [1600, 375]) {
  test(`bottom utilities close before opening dialogs and restore focus at ${width}px`, async ({ page }) => {
    await page.route('**/api/v1/documents/trash', route => route.fulfill({ json: [] }));
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
    const trigger = page.getByRole('button', { name: '设置与帮助', exact: true });
    const menu = page.getByRole('menu', { name: '工作区工具' });
    await expect(page.locator('.page-tree').getByRole('button', { name: '设置', exact: true })).toHaveCount(0);
    await expect(page.locator('.page-tree').getByRole('button', { name: '回收站', exact: true })).toHaveCount(0);
    await expect(menu).toHaveCount(0);
    await trigger.click();
    await expect(menu.getByRole('menuitem', { name: '设置', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: '回收站', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    const trash = page.getByRole('dialog', { name: '回收站', exact: true });
    await expect(trash).toBeVisible();
    await expect(menu).toHaveCount(0);
    await trash.getByRole('button', { name: '关闭回收站' }).click();
    await expect(trigger).toBeFocused();

    await trigger.click();
    await menu.getByRole('menuitem', { name: /键盘快捷键/ }).click();
    await expect(page.getByRole('dialog', { name: '快捷键', exact: true })).toBeVisible();
    await expect(menu).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();

    await trigger.click();
    await menu.evaluate(element =>
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })),
    );
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    if (width < 720) {
      await expect(page.locator('.page-tree')).toHaveAttribute('aria-modal', 'true');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: '展开页面列表', exact: true })).toBeFocused();
    }
  });
}
