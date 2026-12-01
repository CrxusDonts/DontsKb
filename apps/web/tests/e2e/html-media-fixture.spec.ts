import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('an article keeps the same interactive HTML across viewport exits', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/html-media.html?article');
  const work = page.locator('[data-blockid="fixture-article-work"]');
  const frame = work.locator('iframe');
  await expect(work).not.toBeInViewport();
  await expect(work.getByText('滚动到此处加载预览')).toBeAttached();
  await expect(frame).toHaveCount(0);
  await work.scrollIntoViewIfNeeded();
  const guest = frame.contentFrame().frameLocator('iframe');
  await guest.getByRole('button', { name: '1' }).click();
  const changed = guest.getByRole('button', { name: '2' });
  await expect(changed).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(work).not.toBeInViewport();
  await expect(frame).toHaveCount(1);
  await work.scrollIntoViewIfNeeded();
  await expect(changed).toBeVisible({ timeout: 3000 });
});

for (const [width, theme] of [
  [1280, 'light'],
  [1280, 'dark'],
  [375, 'light'],
] as const) {
  test(`HTML source and isolated preview retain drafts, focus and save at ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/html-media.html');
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const trigger = page.getByRole('button', { name: '打开 HTML', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '插入 HTML', exact: true });
    await expect(dialog).toBeVisible();
    await page.getByRole('button', { name: '粘贴代码', exact: true }).click();
    const source =
      '<!doctype html><meta charset="utf-8"><button onclick="this.textContent=\'运行成功\'">点击运行</button>';
    await dialog.getByLabel('HTML 代码').fill(source);
    await dialog.getByRole('button', { name: '查看效果', exact: true }).click();
    await expect(dialog.getByRole('tab', { name: '预览', exact: true })).toHaveAttribute('aria-selected', 'true');
    const preview = dialog.locator('iframe');
    await expect(preview).toHaveAttribute('sandbox', 'allow-scripts');
    await preview.contentFrame().locator('iframe').contentFrame().getByRole('button', { name: '点击运行' }).click();
    await expect(
      preview.contentFrame().locator('iframe').contentFrame().getByRole('button', { name: '运行成功' }),
    ).toBeVisible();
    await expect(dialog.getByLabel('HTML 代码')).toBeVisible();
    const codeBox = (await dialog.getByRole('tabpanel', { name: '源码' }).boundingBox())!;
    const previewBox = (await dialog.getByRole('tabpanel', { name: '预览' }).boundingBox())!;
    if (width < 768) expect(previewBox.y).toBeGreaterThanOrEqual(codeBox.y + codeBox.height);
    else expect(previewBox.x).toBeGreaterThanOrEqual(codeBox.x + codeBox.width);
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.width).toBeLessThanOrEqual(width);
    if (width === 1280) expect(Math.round(bounds.width)).toBe(1100);
    await dialog.getByLabel('标题', { exact: true }).fill('媒体 HTML 验收');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog.getByLabel('HTML 代码')).toHaveValue(source);
    await dialog.getByRole('button', { name: '插入文章', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel('保存结果')).toHaveText('媒体 HTML 验收');
  });
}
