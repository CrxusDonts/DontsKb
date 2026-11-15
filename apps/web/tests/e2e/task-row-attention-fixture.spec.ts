import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const scenario of [
  { name: 'light', width: 1280, theme: 'light' },
  { name: 'dark-narrow', width: 360, theme: 'dark' },
]) {
  test(`ordinary click does not outline a task, keyboard focus stays visible ${scenario.name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: scenario.width, height: 800 });
    await page.goto('/tests/e2e/fixtures/task-row-attention.html');
    await page.evaluate(theme => (document.documentElement.dataset.theme = theme), scenario.theme);
    const row = page.getByRole('article');
    await page.getByText('MySQL 包含连接、查询处理和存储引擎。', { exact: true }).click();
    await expect(row).toBeFocused();
    expect(await row.evaluate(node => getComputedStyle(node).boxShadow)).toBe('none');
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `task-13-pointer-${scenario.name}.png`)
        : testInfo.outputPath('pointer.png'),
    });
    await page.keyboard.press('Tab');
    await row.focus();
    await expect(row).toBeFocused();
    expect(await row.evaluate(node => getComputedStyle(node).boxShadow)).not.toBe('none');
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `task-13-keyboard-${scenario.name}.png`)
        : testInfo.outputPath('focus.png'),
    });
  });
}
