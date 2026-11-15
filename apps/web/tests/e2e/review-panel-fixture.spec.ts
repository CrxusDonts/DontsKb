import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const scenario of [
  { name: 'light', theme: 'light', width: 1280, embedded: false },
  { name: 'dark-narrow', theme: 'dark', width: 360, embedded: true },
]) {
  test(`review ${scenario.name}`, async ({ page }, info) => {
    await page.setViewportSize({ width: scenario.width, height: 800 });
    await page.goto('/tests/e2e/fixtures/review-panel.html' + (scenario.embedded ? '?embedded' : ''));
    await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), scenario.theme);
    const trigger = page.getByRole('button', { name: '查看并确认' });
    await trigger.click();
    await expect(page.getByRole('region', { name: '审阅文章' })).toBeVisible();
    if (scenario.embedded) await expect(page.getByRole('dialog')).toHaveCount(0);
    else await expect(page.getByRole('dialog', { name: '审阅文章' })).toBeVisible();
    await expect(page.getByRole('button', { name: '关闭' })).toHaveCount(0);
    await expect(page.getByLabel('审阅内容')).toContainText('更新后的说明');
    await page.getByRole('tab', { name: '查看差异' }).click();
    await expect(page.getByLabel('审阅内容')).toContainText('原来的说明');
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `task-12-${scenario.name}.png`)
        : info.outputPath('review.png'),
    });
    if (scenario.embedded) {
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await trigger.click();
    }
    await page.getByRole('button', { name: '返回对话' }).click();
    await expect(trigger).toBeFocused();
  });
}
test('embedded parent sheet keeps review open until its nested menu closes and composing Escape is ignored', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/tests/e2e/fixtures/review-panel.html?embedded&nested');
  const parent = page.getByRole('dialog', { name: 'Agent 父面板' });
  await expect(parent).toBeVisible();
  const trigger = page.getByRole('button', { name: '查看并确认' });
  await trigger.click();
  const review = page.getByRole('region', { name: '审阅文章' });
  await expect(review).toBeVisible();
  await page.getByRole('button', { name: '审阅更多' }).click();
  await expect(page.getByRole('menuitem', { name: '菜单项' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: '菜单项' })).toHaveCount(0);
  await expect(review).toBeVisible();
  await expect(parent).toBeVisible();
  await page.getByRole('button', { name: '审阅浮层' }).click();
  await expect(page.getByText('浮层内容')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('浮层内容')).toHaveCount(0);
  await expect(review).toBeVisible();
  await expect(parent).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true }),
    ),
  );
  await expect(review).toBeVisible();
  await expect(parent).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(review).toHaveCount(0);
  await expect(parent).toBeVisible();
  await expect(trigger).toBeFocused();
});
