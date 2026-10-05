import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test('real iframe protocol keeps failed uploads atomic, retries, cancels and reopens', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/diagrams.html?fail');
  await page.getByRole('button', { name: '打开图表' }).click();
  await expect(page.getByLabel('待保存')).toHaveText('true');
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('#loaded')).toContainText('mxGraphModel');
  await frame.getByRole('button', { name: '保存并退出' }).click();
  await expect(page.getByRole('alert')).toContainText('原图保持不变');
  await expect(page.getByLabel('保存引用')).toHaveText('null');
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('上传次数')).toHaveText('3');
  await expect(page.getByLabel('保存引用')).toContainText('000000000003');
  await expect(page.getByLabel('待保存')).toHaveText('false');
  await page.getByRole('button', { name: '打开图表' }).click();
  await expect(frame.locator('#loaded')).toContainText('mxGraphModel');
  await frame.getByRole('button', { name: '退出修改' }).click();
  await page.getByRole('button', { name: '继续编辑图表', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await frame.getByRole('button', { name: '退出修改' }).click();
  await page.getByRole('button', { name: '放弃修改', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('上传次数')).toHaveText('3');
});
