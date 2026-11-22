import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test('synthetic service settings save, clear, light/dark and narrow layout', async ({ page }, info) => {
  await page.goto('/tests/e2e/fixtures/tool-service-settings.html');
  const tavily = page.getByRole('group', { name: 'Tavily 网页搜索' });
  await expect(tavily.getByRole('switch')).not.toBeChecked();
  await expect(tavily.getByRole('button', { name: '保存 Tavily' })).toBeDisabled();
  await tavily.getByLabel('Tavily API Key', { exact: true }).fill('synthetic-fixture-value');
  await tavily.getByRole('switch').click();
  await tavily.getByRole('button', { name: '保存 Tavily' }).click();
  await expect(tavily.getByText('已保存配置，未测试服务连通性。')).toBeVisible();
  await expect(tavily.getByLabel('Tavily API Key', { exact: true })).toHaveValue('');
  const e2b = page.getByRole('group', { name: 'E2B 代码沙箱' });
  await e2b.getByLabel('E2B API Key', { exact: true }).fill('synthetic-fixture-value');
  await e2b.getByRole('switch', { name: '启用 E2B' }).click();
  await expect(e2b.getByRole('button', { name: '保存 E2B' })).toBeDisabled();
  await e2b.getByLabel('E2B 模板 ID').fill('template_test-1');
  await e2b.getByRole('button', { name: '保存 E2B' }).click();
  await expect(e2b.getByLabel('E2B API Key', { exact: true })).toHaveValue('');
  await page.screenshot({ path: info.outputPath('service-settings-light.png'), fullPage: true });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.screenshot({ path: info.outputPath('service-settings-dark.png'), fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('service-settings-narrow.png'), fullPage: true });
  await tavily.getByRole('button', { name: '清除 Tavily Key' }).click();
  await expect(tavily.getByRole('switch')).not.toBeChecked();
  await tavily.getByRole('button', { name: '保存 Tavily' }).click();
  await expect(tavily.getByText('未配置 Key，默认关闭。')).toBeVisible();
  expect(
    await page.evaluate(() => JSON.stringify([Object.values(localStorage), Object.values(sessionStorage)])),
  ).not.toContain('synthetic-fixture-value');
});
test('synthetic conflict keeps key until a separate confirmation', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/tool-service-settings.html?failure=conflict');
  const tavily = page.getByRole('group', { name: 'Tavily 网页搜索' });
  await tavily.getByLabel('Tavily API Key', { exact: true }).fill('synthetic-fixture-value');
  await tavily.getByRole('button', { name: '保存 Tavily' }).click();
  await tavily.getByRole('button', { name: '读取最新版本' }).click();
  await expect(tavily.getByLabel('Tavily API Key', { exact: true })).toHaveValue('synthetic-fixture-value');
  await tavily.getByRole('button', { name: '按最新版本保存 Tavily' }).click();
  await expect(tavily.getByLabel('Tavily API Key', { exact: true })).toHaveValue('');
});
