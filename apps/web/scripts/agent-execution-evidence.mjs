import { expect } from '@playwright/test';

export async function openExecutionRecord(page, row, toolName) {
  const steps = row.getByRole('group', { name: '执行步骤', exact: true });
  const toggle = steps.locator('[data-slot="chain-of-thought-trigger"]');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await steps.getByRole('button', { name: '查看完整记录', exact: true }).click();
  const inspector = page.getByRole('dialog', { name: '完整执行记录', exact: true });
  const allRecords = inspector.locator('[data-execution-record]');
  let records = inspector.locator('[data-execution-kind="tool"]').filter({
    has: page.locator('[data-slot="tool-trigger"]'),
  });
  if (toolName) records = records.filter({ has: page.getByRole('button', { name: toolName, exact: true }) });
  await expect(allRecords.first()).toBeAttached();
  const earlier = inspector.getByRole('button', { name: '查看更早步骤', exact: true });
  while ((await records.count()) === 0 && (await earlier.isVisible())) {
    const count = await allRecords.count();
    await earlier.click();
    await expect.poll(() => allRecords.count()).toBeGreaterThan(count);
  }
  const record = records.first();
  const trigger = record.locator('[data-slot="tool-trigger"]');
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  return { inspector, detail: record.locator('[data-slot="execution-raw-detail"]') };
}

export async function assertToolDetailLoaded(detail, timeout = 30000) {
  await expect(detail.getByRole('heading', { name: '参数', exact: true })).toBeVisible({ timeout });
  await expect(detail.getByRole('heading', { name: /^(结果|错误)$/ })).toBeVisible({ timeout });
  await expect(detail.locator('pre')).toHaveCount(2, { timeout });
  await expect(detail.locator('pre').nth(1)).not.toBeEmpty({ timeout });
}
