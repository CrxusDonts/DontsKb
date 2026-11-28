import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const scenario of [
  { name: 'light', theme: 'light', width: 1280, motion: 'no-preference' as const },
  { name: 'dark-narrow-reduced', theme: 'dark', width: 360, motion: 'reduce' as const },
]) {
  test(`outcome ${scenario.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: scenario.width, height: 800 });
    await page.emulateMedia({ reducedMotion: scenario.motion });
    await page.goto('/tests/e2e/fixtures/task-outcome.html');
    await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), scenario.theme);
    await expect(page.getByText('正在读取对话…')).toBeVisible();
    await page.getByRole('button', { name: '模拟读取失败' }).click();
    await expect(page.getByRole('alert')).toHaveText('对话暂时无法读取');
    await page.getByRole('button', { name: '重试读取' }).click();
    await expect(page.getByText('已完成部分交付成果，其余项目仍待继续处理。')).toBeVisible();
    await expect(page.getByText('现有资料不足以确认结论。')).toBeVisible();
    await expect(page.getByText('旧内容')).toHaveCount(0);
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `task-11-${scenario.name}.png`)
        : testInfo.outputPath('outcome.png'),
    });
  });
}
