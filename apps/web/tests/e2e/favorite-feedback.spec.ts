import { expect, test } from '@playwright/test';

test('confirmed favorite removal offers undo without stealing writing focus', async ({ page }, testInfo) => {
  await page.goto('/tests/e2e/fixtures/favorite-feedback.html');
  await page.getByRole('button', { name: '取消收藏页面' }).click();
  const editor = page.getByRole('textbox', { name: '正文编辑区' });
  await editor.focus();
  await expect(page.getByRole('status')).toContainText('已取消收藏');
  await expect(editor).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('favorite-undo.png') });
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消收藏页面' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('undo failures retain a working retry and later favorite intent dismisses the previous undo', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/favorite-feedback.html');
  await page.getByRole('button', { name: '下一次撤销失败' }).click();
  await page.getByRole('button', { name: '取消收藏页面' }).click();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/无法恢复收藏/);
  await page.getByRole('button', { name: '重试撤销' }).click();
  await expect(page.getByRole('button', { name: '取消收藏页面' })).toBeVisible();
  await page.getByRole('button', { name: '取消收藏页面' }).click();
  await expect(page.getByRole('status')).toContainText('已取消收藏');
  await page.getByRole('button', { name: '收藏页面', exact: true }).click();
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '取消收藏页面' })).toBeVisible();
});

test('empty export explains the next benefit and references has a compact single sentence', async ({
  page,
}, testInfo) => {
  await page.goto('/tests/e2e/fixtures/favorite-feedback.html');
  await expect(page.getByText('选择页面后查看它关联的内容。')).toBeVisible();
  await page.getByRole('button', { name: '打开空导出' }).click();
  await expect(page.getByText('写下第一页后，即可把内容与附件打包带走。')).toBeVisible();
  await expect(page.getByRole('button', { name: '下载 ZIP' })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('export-empty.png') });
});

for (const narrow of [false, true]) {
  test.describe(`favorite touch ${narrow}`, () => {
    test.use({ hasTouch: narrow });
    test(`favorite star remains legible with a usable ${narrow ? 'narrow-screen' : 'desktop'} target`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      if (narrow) await page.setViewportSize({ width: 375, height: 900 });
      await page.goto('/tests/e2e/fixtures/favorite-feedback.html');
      const favorite = page.getByRole('button', { name: '取消收藏页面' });
      const star = await favorite.locator('svg').boundingBox();
      expect(star!.width).toBeGreaterThanOrEqual(16);
      expect(star!.height).toBeGreaterThanOrEqual(16);
      const target = await favorite.boundingBox();
      expect(target!.width).toBeGreaterThanOrEqual(narrow ? 44 : 32);
      expect(target!.height).toBeGreaterThanOrEqual(narrow ? 44 : 32);
    });
  });
}
