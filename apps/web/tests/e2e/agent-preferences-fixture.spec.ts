import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
const shot = (name: string, fallback: string) =>
  process.env.DONTS_TEST_EVIDENCE ? join(process.env.DONTS_TEST_EVIDENCE, name) : fallback;

test('synthetic settings render in light, dark and narrow viewports', async ({ page }, info) => {
  await page.goto('/tests/e2e/fixtures/agent-preferences.html');
  await expect(page.getByText('偏好简体中文，回答简洁清楚。')).toBeVisible();
  await expect(page.getByText('knowledge-synthesis')).toBeVisible();
  await expect(page.getByText('plot-chart')).toBeVisible();
  await page.screenshot({ path: shot('task-16-light.png', info.outputPath('light.png')) });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot('task-16-dark.png', info.outputPath('dark.png')) });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: shot('task-16-narrow.png', info.outputPath('narrow.png')), fullPage: true });
  await page.getByRole('button', { name: '管理记忆 偏好简体中文，回答简洁清楚。' }).click();
  await page.getByRole('menuitem', { name: '纠正' }).click();
  await expect(page.getByRole('textbox', { name: '纠正内容' })).toBeFocused();
});

test('synthetic initial failure recovers and empty skill opens create dialog', async ({ page }, info) => {
  await page.goto('/tests/e2e/fixtures/agent-preferences.html?mode=error');
  await expect(page.getByText('个人记忆尚未读取，请重试。')).toBeVisible();
  await page.screenshot({ path: shot('task-16-error.png', info.outputPath('error.png')) });
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByText('偏好简体中文，回答简洁清楚。')).toBeVisible();
  await page.goto('/tests/e2e/fixtures/agent-preferences.html?mode=empty');
  await expect(page.getByText('还没有记忆')).toBeVisible();
  await page.getByRole('button', { name: '新建技能' }).first().click();
  await expect(page.getByRole('dialog', { name: '新建技能' })).toBeVisible();
});

test('views builtin skill as read-only and deletes user skill after confirmation', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-preferences.html');
  await page.getByRole('button', { name: '查看 knowledge-synthesis' }).click();
  await expect(page.getByRole('dialog', { name: 'knowledge-synthesis' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '删除 plot-chart' }).click();
  await expect(page.getByRole('dialog', { name: /删除技能「plot-chart」/ })).toBeVisible();
  await page.getByRole('button', { name: '确认删除' }).click();
  await expect(page.getByText('plot-chart')).toHaveCount(0);
});

test('loading skeleton animates unless reduced motion is requested', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/tests/e2e/fixtures/agent-preferences.html?mode=loading');
  const skeleton = page.getByRole('status', { name: '正在读取记忆' });
  await expect(skeleton).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('status', { name: '正在读取技能' })).toBeVisible();
  const animated = skeleton.locator('.kb-skeleton').first();
  expect(await animated.evaluate(el => getComputedStyle(el).animationName)).not.toBe('none');
  await page.screenshot({ path: shot('task-16-loading.png', info.outputPath('loading.png')) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await animated.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});

test('unknown clear cannot start another operation', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-preferences.html?mode=clear-unknown');
  await page.getByRole('button', { name: '更多记忆操作' }).click();
  await page.getByRole('menuitem', { name: '清空全部' }).click();
  const confirm = page.getByRole('button', { name: '确认清空全部记忆' });
  await confirm.click();
  await expect(confirm).toBeDisabled();
  const first = await page.evaluate(() => sessionStorage.getItem('clear-operation'));
  await page.getByRole('button', { name: '按原操作核实重试' }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('clear-operation'))).toBe(first);
});
