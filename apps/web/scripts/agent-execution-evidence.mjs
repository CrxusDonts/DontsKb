import { expect } from '@playwright/test';

export async function openExecutionRecord(page, row, toolLabel) {
  const steps = row.getByRole('group', { name: '执行步骤', exact: true });
  const toggle = steps.locator('[data-slot="chain-of-thought-trigger"]');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await steps.getByRole('button', { name: '查看完整记录', exact: true }).click();
  const inspector = page.getByRole('dialog', { name: '完整执行记录', exact: true });
  const allRecords = inspector.locator('[data-execution-record]');
  let records = inspector.locator('[data-execution-kind="tool"]').filter({
    has: page.locator('[data-slot="chain-of-thought-step-trigger"]'),
  });
  if (toolLabel) records = records.filter({ hasText: toolLabel });
  await expect(allRecords.first()).toBeAttached();
  const earlier = inspector.getByRole('button', { name: '查看更早步骤', exact: true });
  while ((await records.count()) === 0 && (await earlier.isVisible())) {
    const count = await allRecords.count();
    await earlier.click();
    await expect.poll(() => allRecords.count()).toBeGreaterThan(count);
  }
  const record = records.first();
  await record.locator('[data-slot="chain-of-thought-step-trigger"]').click();
  await record.getByRole('button', { name: '原始参数与返回', exact: true }).click();
  return { inspector, detail: record.locator('[data-slot="execution-raw-detail"]') };
}

export async function assertToolDetailLoaded(detail, timeout = 30000) {
  await expect(detail.getByRole('heading', { name: '输入', exact: true })).toBeVisible({ timeout });
  await expect(detail.getByRole('heading', { name: /^返回(与诊断)?$/ })).toBeVisible({ timeout });
  await expect(detail.locator('pre')).toHaveCount(2, { timeout });
  await expect(detail.locator('pre').nth(1)).not.toBeEmpty({ timeout });
}
