import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`shared controls retain keyboard, search and nested focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await page.goto('/tests/e2e/fixtures/component-system.html');
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await expect(page.getByRole('textbox', { name: '标题' })).toHaveAccessibleDescription('保存后可以修改 请填写标题');
    const select = page.getByRole('combobox', { name: '类型', exact: true });
    await select.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await expect(select).toHaveAttribute('aria-expanded', 'false');
    await select.press('ArrowDown');
    await page
      .getByRole('option', { name: '全部', exact: true })
      .dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.getByRole('option', { name: '全部', exact: true }).press('End');
    await expect(page.getByRole('option', { name: '摘录', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(select).toHaveText('摘录');
    await expect(select).toBeFocused();
    await page.getByRole('combobox', { name: '模型', exact: true }).click();
    await page.getByRole('combobox', { name: '模型', exact: true }).fill('模型 49');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: '模型', exact: true })).toHaveValue('模型 49');
    await page.getByRole('combobox', { name: '目标页面', exact: true }).click();
    await page.getByRole('combobox', { name: '目标页面', exact: true }).fill('工作 /');
    await page.getByRole('option', { name: '工作 / 资料' }).click();
    const checkbox = page.getByRole('checkbox', { name: '选择本页' });
    await expect(checkbox).toHaveAttribute('aria-checked', 'mixed');
    await checkbox.press('Space');
    await expect(checkbox).toBeChecked();
    const toggle = page.getByRole('switch', { name: '即时开关' });
    await toggle.press('Space');
    await expect(toggle).toBeChecked();
    const launcher = page.getByRole('button', { name: '打开整理弹窗' });
    await launcher.focus();
    await launcher.press('Enter');
    const nested = page.getByRole('combobox', { name: '弹窗类型' });
    await nested.click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: '整理弹窗' })).toBeVisible();
    await expect(nested).toBeFocused();
    await page.getByRole('button', { name: '完成整理' }).click();
    await expect(launcher).toBeFocused();
    await page.getByRole('button', { name: '操作说明' }).focus();
    await expect(page.getByRole('tooltip')).toHaveText('完整操作说明');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toBeHidden();
    await page.getByRole('button', { name: '整理菜单' }).click();
    await expect(page.getByRole('menuitem', { name: '关联' })).toBeFocused();
    await page.getByRole('menuitem', { name: '关联' }).dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await expect(page.getByRole('menu', { name: '整理菜单' })).toBeVisible();
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', { name: '归档' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '整理菜单' })).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('持久错误');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test.describe('touch hit areas', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
  test('keeps native checkbox and switch targets at least 44px', async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/component-system.html');
    for (const control of [
      page.getByRole('checkbox', { name: '选择本页' }),
      page.getByRole('switch', { name: '即时开关' }),
    ]) {
      const bounds = (await control.boundingBox())!;
      expect(bounds.width).toBeGreaterThanOrEqual(44);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
    }
  });
});
