import { expect } from '@playwright/test';

export async function assertToolDetailLoaded(detail, timeout = 30000) {
  await expect(detail.getByRole('heading', { name: '输入', exact: true })).toBeVisible({ timeout });
  await expect(detail.getByRole('heading', { name: /^返回(与诊断)?$/ })).toBeVisible({ timeout });
  await expect(detail.locator('pre')).toHaveCount(2, { timeout });
  await expect(detail.locator('pre').nth(1)).not.toBeEmpty({ timeout });
}
