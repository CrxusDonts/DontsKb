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
  await page.getByRole('combobox', { name: '响应协议' }).click();
  await page.getByRole('option', { name: 'Gemini' }).click();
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
  await expect(page.getByRole('combobox', { name: '服务商' })).toContainText(
    'Google · https://generativelanguage.googleapis.com',
  );
  await page.getByLabel('模型标识').fill('invalid..model');
  expect(await page.getByLabel('模型标识').evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false);
  await page.getByLabel('模型标识').fill('gemini-2.5-pro');
  expect(await page.getByLabel('模型标识').evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(true);
});

test('the conversation picker distinguishes models with the same name', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-model.html');
  await page.getByRole('button', { name: '选择会话模型' }).click();
  const menu = page.getByRole('listbox');
  const first = menu.getByRole('group', { name: '测试服务商' });
  const second = menu.getByRole('group', { name: '另一服务商' });
  await expect(first.getByRole('option', { name: /同名模型.*fixture-2/ })).toBeVisible();
  await expect(first.getByRole('option', { name: /同名模型.*fixture-4/ })).toBeVisible();
  await expect(second.getByRole('option', { name: '同名模型', exact: true })).toBeVisible();
  await expect(menu).not.toContainText('https://');
  await expect(menu).not.toContainText('fixture-3');
  await second.getByRole('option', { name: '同名模型', exact: true }).click();
  await expect(page.getByLabel('切换请求次数')).toHaveText('1');
  await expect(page.getByRole('button', { name: '选择会话模型' })).toContainText('同名模型');
  await page.getByRole('button', { name: '选择会话模型' }).click();
  const search = page.getByRole('combobox', { name: '搜索模型' });
  await expect(second.getByRole('option')).toHaveAttribute('aria-current', 'true');
  await expect(search).toBeFocused();
  await expect(second.getByRole('option')).toHaveAttribute('aria-selected', 'true');
  await search.press('Home');
  await expect(menu.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await search.press('ArrowDown');
  await expect(menu.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  await search.fill('fixture-4');
  await expect(menu.getByRole('option')).toHaveCount(1);
  await expect(menu.getByRole('option')).toHaveText(/同名模型.*fixture-4/);
});

test('can send and compose the next draft before the model switch is acknowledged', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-model.html');
  await page.getByLabel('模拟网络状态').selectOption('pending');
  const model = page.getByRole('button', { name: '选择会话模型' });
  await model.click();
  await page.getByRole('option', { name: '测试模型 B' }).click();
  await expect(model).toContainText('测试模型 B');
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('切模型时发送的问题');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const log = page.getByRole('log', { name: 'Agent 对话' });
  const echo = log.locator('[data-slot=message][data-from=user]').filter({ hasText: '切模型时发送的问题' });
  await expect(echo).toHaveCount(1);
  await input.fill('下一条草稿');
  await expect(page.getByLabel('消息请求次数')).toHaveText('0');
  await page.getByRole('button', { name: '完成延迟响应' }).click();
  await expect(page.getByLabel('消息请求次数')).toHaveText('1');
  await expect(page.getByLabel('消息绑定的模型修订')).toHaveText('1');
  await expect(echo).toHaveCount(1);
  await expect(input).toHaveValue('下一条草稿');
});

test.describe('narrow touch composer', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('slash is the only skill picker and keeps the caret in the draft', async ({ page }, info) => {
    await page.goto('/tests/e2e/fixtures/agent-model.html?holdSkills');
    await expect(page.getByLabel('技能请求次数')).toHaveText('1');
    await expect(page.getByRole('button', { name: '选择技能' })).toHaveCount(0);
    await page.getByRole('button', { name: '添加附件' }).click();
    await expect(page.getByRole('menuitem', { name: '上传本地文件' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '使用技能' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: '完成技能目录读取' }).click();
    const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
    await input.fill('请 /weekly 保留后文');
    for (let i = 0; i < ' 保留后文'.length; i += 1) await input.press('ArrowLeft');
    const menu = page.getByRole('listbox', { name: '快捷选择技能' });
    const option = menu.getByRole('option', { name: /weekly-report/ });
    await expect(option).toBeVisible();
    await expect(menu.getByText(/Enter 挂载/)).toBeHidden();
    await menu.screenshot({ path: info.outputPath('slash-suggestions.png') });
    await option.tap();
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '移除技能 weekly-report' })).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('请 保留后文');
    await expect.poll(() => input.evaluate((field: HTMLTextAreaElement) => field.selectionStart)).toBe(2);
    await page.keyboard.insertText('先');
    await expect(input).toHaveValue('请 先保留后文');
    await expect(page.getByLabel('消息请求次数')).toHaveText('0');
    await page.getByRole('button', { name: '发送', exact: true }).click();
    await expect(page.getByLabel('消息请求次数')).toHaveText('1');
    await expect(page.getByLabel('消息绑定的技能')).toHaveText('skill-a');
    await expect(page.getByLabel('技能请求次数')).toHaveText('1');
  });
});
