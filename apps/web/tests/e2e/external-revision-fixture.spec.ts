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
  const comparison = page.getByRole('region', { name: '本机与服务器版本对比' });
  await expect(comparison).toContainText('本设备未同步的修改');
  await expect(comparison).toContainText('服务器已保存版本');
  await expect(comparison).toContainText('外部正文 local');
  await expect(comparison.locator('time')).toHaveCount(2);
  await page.getByRole('button', { name: '稍后处理' }).click();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor).toHaveText('外部正文');
  await page.getByRole('button', { name: '冲突', exact: true }).click();
  await page.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }).click();
  await expect(page.getByRole('dialog', { name: '保存冲突' })).toHaveCount(0);
  await expect(page.getByLabel('保存状态')).toHaveText('已保存');
});

test('root notification confirms a checkpoint without stealing focus and expires after its result window', async ({
  page,
}) => {
  await page.goto('/tests/e2e/fixtures/external-revision.html');
  await page.getByRole('button', { name: '展开页面详情' }).click();
  await page.getByRole('tab', { name: '历史', exact: true }).click();
  const checkpoint = page.getByRole('button', { name: '创建检查点' });
  await checkpoint.click();
  const notice = page.getByText('已创建当前页面的检查点。', { exact: true });
  await expect(notice).toBeVisible();
  // The pending checkpoint button is disabled; the result notice must never receive focus.
  await expect
    .poll(() =>
      page.evaluate(() => !document.querySelector('#dontskb-toast-viewport')?.contains(document.activeElement)),
    )
    .toBe(true);
  const rect = await notice.locator('..').boundingBox();
  expect(rect).not.toBeNull();
  expect(rect!.y + rect!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(notice).toHaveCount(0, { timeout: 5000 });
});
