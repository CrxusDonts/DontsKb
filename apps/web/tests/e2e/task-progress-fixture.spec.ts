import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test('preserves steps and recovers a failed earlier page', async ({ page }, testInfo) => {
  await page.goto('/tests/e2e/fixtures/task-progress.html');
  await page.getByText('处理完成 · 1 秒').click();
  await page.getByRole('button', { name: '查看完整记录' }).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('正在读取执行详情');
  await expect(
    page.locator('[data-execution-record="one"]').getByRole('button', { name: 'read_document', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '查看更早步骤' }).click();
  await expect(page.getByRole('alert')).toContainText('其余步骤未能加载');
  await expect(
    page.locator('[data-execution-record="one"]').getByRole('button', { name: 'read_document', exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: process.env.DONTS_TEST_EVIDENCE
      ? join(process.env.DONTS_TEST_EVIDENCE, 'task-progress-more-error.png')
      : testInfo.outputPath('error.png'),
  });
  await page.getByRole('button', { name: '重试' }).click();
  await expect(
    page.locator('[data-execution-record="older"]').getByRole('button', { name: 'read_document', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('[data-execution-record="one"]').getByRole('button', { name: 'read_document', exact: true }),
  ).toBeVisible();
});

test('closing the outer panel invalidates an in-flight detail', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/task-progress.html');
  await page.getByText('处理完成 · 1 秒').click();
  const record = page.getByRole('button', { name: '查看完整记录' });
  await record.click();
  await page
    .locator('[data-execution-record="one"]')
    .getByRole('button', { name: 'read_document', exact: true })
    .click();
  await expect(page.getByText('正在读取详情…')).toBeVisible();
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.evaluate(() => Reflect.get(window, 'resolveFixtureDetail')());
  await record.click();
  await page
    .locator('[data-execution-record="one"]')
    .getByRole('button', { name: 'read_document', exact: true })
    .click();
  await expect(page.getByText('重新读取的详情')).toBeVisible();
  await expect(page.getByText('迟到详情')).toHaveCount(0);
});
