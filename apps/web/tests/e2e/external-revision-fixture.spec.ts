import { expect, test } from '@playwright/test';
import { enterEditMode } from './support/edit-mode';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('untouched editor adopts external content; saved editor retains local undo until explicit acceptance', async ({
  page,
}) => {
  await page.goto('/tests/e2e/fixtures/external-revision.html');
  // The routed document page lands in browse mode; editing needs the explicit switch.
  await enterEditMode(page);
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '外部修改并刷新' }).click();
  await expect(editor).toHaveText('外部正文');
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' local');
  await expect(page.getByLabel('保存状态')).toHaveText('已保存');
  await page.getByRole('button', { name: '外部修改并刷新' }).click();
  await expect(page.getByRole('dialog', { name: '保存冲突' })).toBeVisible();
  await expect(editor).toHaveText('外部正文 local');
  await page.getByRole('button', { name: '稍后处理' }).click();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor).toHaveText('外部正文');
  await page.getByRole('button', { name: '冲突', exact: true }).click();
  await page.getByRole('button', { name: '使用服务器版本' }).click();
  await expect(page.getByRole('dialog', { name: '保存冲突' })).toHaveCount(0);
  await expect(page.getByLabel('保存状态')).toHaveText('已保存');
});
