import { expect, test } from '@playwright/test';
import { openDetails } from './support/shell';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory fixtures.');
for (const kind of ['sidebar', 'details']) {
  test(`${kind} contains mobile keyboard focus and restores its trigger`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode');
    const trigger =
      kind === 'sidebar' ? page.getByRole('button', { name: '打开侧栏', exact: true }) : await openDetails(page);
    if (kind === 'sidebar') await trigger.click();
    const panel = page.getByRole('dialog', { name: kind === 'sidebar' ? '侧栏导航' : '页面详情', exact: true });
    await expect.poll(() => panel.evaluate(node => node.contains(document.activeElement))).toBe(true);
    expect(await page.locator('.workspace-main').evaluate(node => Boolean(node.closest('[inert]')))).toBe(true);
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press(i < 10 ? 'Tab' : 'Shift+Tab');
      expect(await panel.evaluate(node => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect
      .poll(() => page.locator('.workspace-main').evaluate(node => Boolean(node.closest('[inert]'))))
      .toBe(false);
    if (kind === 'sidebar') await trigger.click();
    else await openDetails(page);
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect
      .poll(() => page.locator('.workspace-main').evaluate(node => Boolean(node.closest('[inert]'))))
      .toBe(false);
    await expect(panel).toHaveCount(0);
  });
}
test('drawer permits nested search and blocks background scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode&code-reading');
  await page.getByRole('button', { name: '打开侧栏', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '侧栏导航' });
  const search = drawer.getByRole('button', { name: '搜索或执行命令', exact: true });
  await search.click();
  await expect(page.getByRole('dialog', { name: '命令面板' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  await expect(drawer).toBeVisible();
  await search.press('Control+k');
  const field = page.getByRole('combobox', { name: '搜索页面、卡片或命令' });
  await expect(field).toBeFocused();
  await field.press('Escape');
  await expect(search).toBeFocused();
  const main = page.locator('main');
  const before = await main.evaluate(node => node.scrollTop);
  await page.mouse.move(370, 600);
  await page.mouse.wheel(0, 600);
  expect(await main.evaluate(node => node.scrollTop)).toBe(before);
  await page.locator('[data-slot="sheet-overlay"]').click({ position: { x: 370, y: 600 } });
  await expect(page.getByRole('button', { name: '打开侧栏', exact: true })).toBeFocused();
});
test('touch account trigger has a 44px target', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.goto(`${process.env.E2E_BASE_URL}/tests/e2e/fixtures/editor-controls.html?view-mode`);
  await page.getByRole('button', { name: '打开侧栏', exact: true }).click();
  const box = await page.getByRole('button', { name: '账户与设置' }).boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await context.close();
});
test('short viewport with doubled text keeps the utilities menu inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    }),
  );
  await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode');
  await page.getByRole('button', { name: '账户与设置', exact: true }).click();
  const menu = page.getByRole('menu', { name: '账户与设置' });
  await page.keyboard.press('End');
  const logout = menu.getByRole('menuitem', { name: '退出登录', exact: true });
  await expect(logout).toBeFocused();
  const box = await menu.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(400);
  expect(
    await logout.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(rect.right - 8, rect.y + rect.height / 2));
    }),
  ).toBe(true);
});
for (const width of [1600, 375]) {
  test(`bottom utilities navigate to settings and preserve menu Escape focus at ${width}px`, async ({ page }) => {
    await page.route('**/api/v1/documents/trash**', route =>
      route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 50 } }),
    );
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
    await expect(page.getByRole('textbox', { name: '页面标题' })).toBeVisible();
    await page.evaluate(() => history.replaceState(null, '', '/documents/fixture-parent'));
    for (const [item, heading] of [
      ['回收站', '回收站'],
      ['键盘快捷键', '快捷键'],
    ]) {
      if (width < 768) await page.getByRole('button', { name: '打开侧栏', exact: true }).click();
      const trigger = page.getByRole('button', { name: '账户与设置', exact: true });
      await trigger.focus();
      await trigger.press('Enter');
      const menu = page.getByRole('menu', { name: '账户与设置' });
      await menu.getByRole('menuitem', { name: new RegExp(item!) }).click();
      await expect(menu).toHaveCount(0);
      await expect(page.getByRole('heading', { name: heading!, exact: true })).toBeVisible();
      await expect(page.getByRole('dialog', { name: heading!, exact: true })).toHaveCount(0);
      await page.getByRole('link', { name: '返回', exact: true }).click();
    }
    if (width < 768) await page.getByRole('button', { name: '打开侧栏', exact: true }).click();
    const trigger = page.getByRole('button', { name: '账户与设置', exact: true });
    await trigger.click();
    const menu = page.getByRole('menu', { name: '账户与设置' });
    await menu.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    if (width < 768) {
      await expect(page.getByRole('dialog', { name: '侧栏导航' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: '打开侧栏', exact: true })).toBeFocused();
    }
  });
}

test('Escape cancels keyboard tree movement before closing the mobile drawer', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
  await page.getByRole('button', { name: '打开侧栏', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '侧栏导航' });
  const row = drawer.getByRole('treeitem', { name: '工程笔记', exact: true });
  // 等抽屉完成初始焦点切换且树完成加载后再聚焦目录项。
  await expect(row).toBeVisible();
  await expect.poll(() => drawer.evaluate(node => node.contains(document.activeElement))).toBe(true);
  const order = await drawer
    .getByRole('treeitem')
    .evaluateAll(nodes => nodes.map(node => node.getAttribute('data-page-id')));
  await row.focus();
  await expect(row).toBeFocused();
  await row.press('Space');
  await expect(row).toHaveAttribute('data-dragging', 'true');
  // KeyboardSensor 会在下一轮任务注册键盘监听器；负载较高时，拖动标记可能先出现。
  await row.evaluate(() => new Promise<void>(resolve => setTimeout(resolve)));
  await page.keyboard.press('Escape');
  await expect(drawer).toBeVisible();
  await expect(row).toHaveAttribute('data-dragging', 'false');
  expect(
    await drawer.getByRole('treeitem').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-page-id'))),
  ).toEqual(order);
});
