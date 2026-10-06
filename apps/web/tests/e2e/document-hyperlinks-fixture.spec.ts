import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated Vite fixture.');

test('same-origin hyperlinks navigate in the app, locate the block and preserve back navigation', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html?hyperlinks');
  await expect(page.getByRole('heading', { name: '原页面', exact: true })).toBeVisible();
  await page.evaluate(() => Reflect.set(window, '__fixtureLinkNavigationMarker', 'mounted'));
  const link = page.getByRole('link', { name: '普通超链接到另一页面' });
  await expect(link).toBeVisible();
  const originalPageCount = page.context().pages().length;
  await link.click();
  await expect(page.getByRole('heading', { name: '另一页面', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/documents\/fixture-other\?block=other-block$/);
  await expect(page.locator('[data-blockid="other-block"]')).toHaveClass(/block-target-flash/);
  expect(await page.evaluate(() => Reflect.get(window, '__fixtureLinkNavigationMarker'))).toBe('mounted');
  expect(page.context().pages()).toHaveLength(originalPageCount);
  await page.goBack();
  await expect(page.getByRole('heading', { name: '原页面', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '普通超链接到另一页面' })).toBeVisible();
});

test('plain hyperlink clicks stay in the current document while editing', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html?hyperlinks');
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('link', { name: '普通超链接到另一页面' }).click();
  await expect(editor).toBeFocused();
  await expect(page).toHaveURL(/\/documents\/fixture-parent$/);
  await page.keyboard.insertText('编辑内容');
  await expect(editor).toContainText('编辑内容');
});

test('internal hyperlink navigation respects unsafe draft departure protection', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html?hyperlinks');
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '启用草稿写入故障' }).click();
  await page.getByRole('button', { name: '模拟断网' }).click();
  await page.getByRole('link', { name: '普通超链接到另一页面' }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('未持久化的修改');
  await expect(editor).toContainText('未持久化的修改');
  await page.getByRole('button', { name: '浏览', exact: true }).click();
  await editor.getByRole('link', { name: /普通超链接/ }).click();
  await expect(page.getByRole('dialog', { name: '修改尚未安全保存' })).toBeVisible();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/fixture-parent$/);
  await expect(editor).toContainText('未持久化的修改');
});
