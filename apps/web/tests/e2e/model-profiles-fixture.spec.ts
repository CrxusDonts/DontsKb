import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test('model editor recovers an unknown save without persisting the key', async ({ page }, info) => {
  await page.goto('/tests/e2e/fixtures/model-profiles.html');
  await page
    .getByRole('group', { name: '服务商 A · https://example.test/v1' })
    .getByRole('button', { name: '添加模型' })
    .click();
  await page.getByLabel('名称').fill('新模型');
  await page.getByLabel('模型标识').fill('new-model');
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
  await expect(
    page.getByRole('group', { name: '服务商 A · https://example.test/v1' }).getByRole('button', { name: '添加模型' }),
  ).toBeEnabled();
  await expect(page.getByText('系统默认', { exact: true })).toHaveCount(0);
});

test('configures a Gemini provider and associates a model with it', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/model-profiles.html');
  await page.getByRole('button', { name: '添加服务商' }).click();
  await page.getByLabel('名称').fill('Google');
  await page.getByLabel('响应协议').selectOption('gemini');
  await expect(page.getByLabel('API 基础地址')).toHaveValue('https://generativelanguage.googleapis.com');
  await page.getByLabel('API 基础地址').fill('https://generativelanguage.googleapis.com/v1beta');
  await page.getByLabel('API Key').fill('fixture-key');
  await page.getByRole('button', { name: '保存服务商' }).click();
  await expect(page.getByRole('alert')).toContainText('不要包含');
  await page.getByLabel('API 基础地址').fill('https://generativelanguage.googleapis.com');
  await page.getByRole('switch', { name: '使用出站代理' }).click();
  await expect(page.getByText(/模型密钥和对话内容会发送给自托管代理/)).toBeVisible();
  await page.getByRole('button', { name: '保存服务商' }).click();
  await expect(page.getByRole('group', { name: 'Google · https://generativelanguage.googleapis.com' })).toBeVisible();
  await page
    .getByRole('group', { name: 'Google · https://generativelanguage.googleapis.com' })
    .getByRole('button', { name: '添加模型' })
    .click();
  await expect(page.getByLabel('服务商')).toHaveValue('q');
  await page.getByLabel('模型标识').fill('invalid..model');
  expect(await page.getByLabel('模型标识').evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false);
  await page.getByLabel('模型标识').fill('gemini-2.5-pro');
  expect(await page.getByLabel('模型标识').evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(true);
});

test('the conversation picker distinguishes models with the same name', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-model.html');
  await page.getByRole('button', { name: '选择会话模型' }).click();
  const menu = page.getByRole('menu');
  const first = menu.getByRole('group', { name: '测试服务商' });
  const second = menu.getByRole('group', { name: '另一服务商' });
  await expect(first.getByRole('menuitem', { name: /同名模型.*fixture-2/ })).toBeVisible();
  await expect(first.getByRole('menuitem', { name: /同名模型.*fixture-4/ })).toBeVisible();
  await expect(second.getByRole('menuitem', { name: '同名模型', exact: true })).toBeVisible();
  await expect(menu).not.toContainText('https://');
  await expect(menu).not.toContainText('fixture-3');
  await second.getByRole('menuitem', { name: '同名模型', exact: true }).click();
  await expect(page.getByLabel('切换请求次数')).toHaveText('1');
  await expect(page.getByRole('button', { name: '选择会话模型' })).toHaveText('同名模型');
  await page.getByRole('button', { name: '选择会话模型' }).click();
  await expect(second.getByRole('menuitem').getByLabel('当前模型')).toBeVisible();
  await expect(second.getByRole('menuitem')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
});
