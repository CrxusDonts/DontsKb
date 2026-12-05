import { expect, test } from '@playwright/test';
import { enterEditMode } from './support/edit-mode';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test('two offline tabs retain independent IndexedDB drafts across close and recovery', async ({ page, context }) => {
  const second = await context.newPage();
  for (const tab of [page, second]) {
    await tab.goto('/tests/e2e/fixtures/departure.html');
    await enterEditMode(tab);
    await tab.getByRole('button', { name: '模拟断网', exact: true }).click();
  }
  await page.getByRole('textbox', { name: '页面标题', exact: true }).fill('会话 A 离线快照');
  await second.getByRole('textbox', { name: '页面标题', exact: true }).fill('会话 B 离线快照');
  await page.getByRole('textbox', { name: '正文编辑器', exact: true }).fill('A 会话独立正文');
  await second.getByRole('textbox', { name: '正文编辑器', exact: true }).fill('B 会话独立正文');
  for (const tab of [page, second]) await expect(tab.getByLabel('保存状态', { exact: true })).toHaveText('尚未同步');
  await page.close();
  await second.close();
  const recovered = await context.newPage();
  await recovered.goto('/tests/e2e/fixtures/departure.html');
  await expect(recovered.getByRole('dialog', { name: '发现本地草稿', exact: true })).toBeVisible();
  const sessions = recovered.getByRole('combobox', { name: '待恢复的编辑会话' });
  await sessions.click();
  const options = recovered.getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(recovered.getByRole('listbox')).toContainText('会话 A 离线快照');
  await expect(recovered.getByRole('listbox')).toContainText('会话 B 离线快照');
  await recovered.keyboard.press('Escape');
  await recovered.getByRole('button', { name: '继续编辑本机草稿', exact: true }).click();
  await expect(recovered.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  await expect(recovered.getByRole('textbox', { name: '正文编辑器', exact: true })).toContainText('A 会话独立正文');
  await recovered.getByRole('button', { name: '查看其他本机草稿（1）', exact: true }).click();
  await expect(recovered.getByRole('dialog', { name: '草稿版本冲突', exact: true })).toContainText('B 会话独立正文');
});
