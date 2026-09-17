import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory fixtures.');

for (const drawer of [
  { trigger: '展开页面列表', selector: '.page-tree' },
  { trigger: '展开页面详情', selector: '.context-panel' },
]) {
  test(`${drawer.trigger} contains mobile keyboard focus and restores its trigger`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode');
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
    await expect(trigger).toBeFocused();
    await expect(page.locator('.workspace-main')).not.toHaveAttribute('inert', '');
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
  const target = page.locator('.workspace-topbar .account-trigger');
  const box = await target.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await context.close();
});
