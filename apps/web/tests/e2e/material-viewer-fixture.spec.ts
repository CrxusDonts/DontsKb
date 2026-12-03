import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const evidence = (name: string, fallback: string) =>
  process.env.DONTS_TEST_EVIDENCE ? join(process.env.DONTS_TEST_EVIDENCE, name) : fallback;

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const scenario of [
  { name: 'light', theme: 'light', width: 1280, motion: 'no-preference' as const },
  { name: 'dark-narrow-reduced', theme: 'dark', width: 360, motion: 'reduce' as const },
]) {
  test(`material viewer ${scenario.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: scenario.width, height: 800 });
    await page.emulateMedia({ reducedMotion: scenario.motion });
    await page.goto('/tests/e2e/fixtures/material-viewer.html');
    await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), scenario.theme);
    const trigger = page.getByRole('button', { name: '打开材料' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    const skeleton = dialog.getByRole('status', { name: '正在读取' }).locator('.kb-skeleton').first();
    await expect(skeleton).toBeVisible();
    if (scenario.motion === 'reduce') await expect(skeleton).toHaveCSS('animation-name', 'none');
    else await expect(skeleton).toHaveCSS('animation-name', 'kb-skeleton-pulse');
    await expect(dialog.getByText('这是一份用于检查界面的合成材料。')).toBeVisible();
    await expect(dialog.getByRole('button', { name: '关闭' })).toHaveCount(1);
    await page.screenshot({
      path: evidence(`material-${scenario.name}.png`, testInfo.outputPath('ready.png')),
    });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });
}

for (const kind of ['initial', 'more'] as const) {
  test(`material viewer recovers from ${kind} failure`, async ({ page }, testInfo) => {
    await page.goto(`/tests/e2e/fixtures/material-viewer.html?fail=${kind}`);
    await page.getByRole('button', { name: '打开材料' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('status', { name: '正在读取' }).locator('.kb-skeleton').first()).toBeVisible();
    await page.screenshot({ path: evidence(`material-${kind}-loading.png`, testInfo.outputPath('loading.png')) });
    if (kind === 'more') {
      await expect(dialog.getByText('这是一份用于检查界面的合成材料。')).toBeVisible();
      await dialog.getByRole('button', { name: '继续读取材料' }).click();
      const reading = dialog.getByRole('button', { name: /正在读取/ });
      await expect(reading).toHaveAttribute('aria-busy', 'true');
      await expect(reading).toBeDisabled();
      await expect(reading.locator('[data-slot="spinner"]')).toBeVisible();
      await expect(dialog.getByText('这是一份用于检查界面的合成材料。')).toBeVisible();
      await page.screenshot({ path: evidence('material-more-loading.png', testInfo.outputPath('more-loading.png')) });
    }
    await expect(dialog.getByRole('alert')).toContainText(kind === 'initial' ? '无法加载这份材料' : '剩余内容未能加载');
    if (kind === 'more') await expect(dialog.getByText('这是一份用于检查界面的合成材料。')).toBeVisible();
    await page.screenshot({ path: evidence(`material-${kind}-error.png`, testInfo.outputPath('error.png')) });
    await dialog.getByRole('button', { name: '重试' }).click();
    await expect(
      dialog.getByText(
        kind === 'initial'
          ? '这是一份用于检查界面的合成材料。'
          : '这是一份用于检查界面的合成材料。这是继续读取的内容。',
      ),
    ).toBeVisible();
  });
}
