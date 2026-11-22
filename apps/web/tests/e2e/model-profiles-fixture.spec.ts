import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test('model editor recovers an unknown save without persisting the key', async ({ page }, info) => {
  await page.goto('/tests/e2e/fixtures/model-profiles.html');
  await page.getByRole('button', { name: '添加模型' }).click();
  await page.getByLabel('名称').fill('新模型');
  await page.getByLabel('API 基础地址').fill('https://new.test/v1');
  await page.getByLabel('模型标识').fill('new-model');
  await page.getByLabel('API Key', { exact: true }).fill('synthetic-secret');
  await page.screenshot({
    path: process.env.DONTS_TEST_EVIDENCE
      ? join(process.env.DONTS_TEST_EVIDENCE, 'task-14-editor.png')
      : info.outputPath('editor.png'),
  });
  await page.getByRole('button', { name: '保存配置' }).click();
  await expect(page.getByText(/保存结果尚未确认/)).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('synthetic-secret');
  await page.reload();
  await page.getByRole('button', { name: '恢复未确认保存' }).click();
  await expect(page.getByLabel('API Key', { exact: true })).toHaveValue('');
  await page.getByLabel('API Key', { exact: true }).fill('synthetic-secret');
  await page.getByRole('button', { name: '核实并重试' }).click();
  await expect(page.getByText('新模型')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.screenshot({
    path: process.env.DONTS_TEST_EVIDENCE
      ? join(process.env.DONTS_TEST_EVIDENCE, 'task-14-narrow-dark.png')
      : info.outputPath('narrow.png'),
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('an account without personal models is guided to configure one', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/model-profiles.html?empty');
  await expect(page.getByText('选择默认模型', { exact: true })).toBeVisible();
  await expect(page.getByText('还没有保存的模型')).toBeVisible();
  await expect(page.getByRole('button', { name: '添加模型' })).toBeEnabled();
  await expect(page.getByText('系统默认', { exact: true })).toHaveCount(0);
});
