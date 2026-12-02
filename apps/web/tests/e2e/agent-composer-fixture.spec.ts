import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test('model selection and context controls remain usable on a narrow screen', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/tests/e2e/fixtures/agent-composer.html');
  await page.getByRole('button', { name: '选择会话模型' }).click();
  await page.getByRole('option', { name: '模型 B' }).click();
  await expect(page.getByRole('button', { name: '选择会话模型' })).toContainText('模型 B');
  await page.getByRole('button', { name: '附加当前文章' }).click();
  await expect(page.getByRole('button', { name: '移除上下文 示例文章' })).toBeVisible();
  await page.screenshot({
    path: process.env.DONTS_TEST_EVIDENCE
      ? join(process.env.DONTS_TEST_EVIDENCE, 'task-15-composer-narrow.png')
      : info.outputPath('composer.png'),
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
