import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
const shot = (name: string, fallback: string) =>
  process.env.DONTS_TEST_EVIDENCE ? join(process.env.DONTS_TEST_EVIDENCE, name) : fallback;
test('synthetic light, dark, narrow and loading motion', async ({ page }, info) => {
  await page.goto('/tests/e2e/fixtures/execution-settings.html');
  await page.getByRole('button', { name: '展开执行限制' }).click();
  await expect(page.getByLabel('最长运行时间')).toHaveValue('60');
  await page.screenshot({ path: shot('task-4-client-light.png', info.outputPath('light.png')) });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.screenshot({ path: shot('task-4-client-dark.png', info.outputPath('dark.png')) });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: shot('task-4-client-narrow.png', info.outputPath('narrow.png')), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.goto('/tests/e2e/fixtures/execution-settings.html?loading');
  await page.getByRole('button', { name: '展开执行限制' }).click();
  const pulse = page.getByRole('status', { name: '正在读取执行限制' }).locator('.motion-safe\\:animate-pulse').first();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await pulse.evaluate(el => getComputedStyle(el).animationName)).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await pulse.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});
test('synthetic load error recovers', async ({ page }, info) => {
  await page.goto('/tests/e2e/fixtures/execution-settings.html?error');
  await page.getByRole('button', { name: '展开执行限制' }).click();
  await expect(page.getByText('执行限制读取失败，请重试。')).toBeVisible();
  await page.screenshot({ path: shot('task-4-client-error.png', info.outputPath('error.png')) });
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByLabel('最长运行时间')).toHaveValue('60');
});
