import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated in-memory Vite fixture.');

for (const width of [1280, 375]) {
  test(`hierarchy, selection and page actions follow the navigation design at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
    const navigation = page.getByRole(width < 720 ? 'dialog' : 'navigation', { name: '页面列表', exact: true });
    await expect(navigation.locator('.tree-section-count')).toHaveText('45');
    const parent = navigation.getByRole('treeitem', { name: '产品与设计', exact: true });
    const child = navigation.getByRole('treeitem', { name: '知识工作区', exact: true });
    await expect(parent).toHaveAttribute('data-folder', 'true');
    await expect(child).toHaveAttribute('aria-level', '2');
    expect(await child.locator('.page-hierarchy-guides > span').count()).toBe(1);
    const padding = await child.locator('.page-row-title').evaluate(element => getComputedStyle(element).paddingLeft);
    expect(padding).toBe('16px');
    await parent.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(child).toHaveCount(0);
    await expect(navigation.locator('.tree-section-count')).toHaveText('45');
    await page.keyboard.press('ArrowRight');
    await expect(child).toBeVisible();
    await child.locator('.page-link').click();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('知识工作区');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
    await expect(child).toHaveAttribute('aria-selected', 'true');
    await expect(child.locator('.page-more-actions')).toHaveCSS('opacity', '1');
    await child.locator('.page-more-actions').click();
    await expect(page.getByRole('menuitem', { name: '新建子页面', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(child.locator('.page-more-actions')).toBeFocused();
    await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeAttached();
    await expect(navigation.locator('.page-target-flash')).toHaveCount(0);
    await navigation.locator('.page-tree-scroll').evaluate(element => {
      element.scrollLeft = 0;
      element.scrollTop = 0;
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/private/tmp/navigation-actual-tree-${width}.png` });
  });
}

test('outline shows real counts, normalized heading levels and reveals the reading position', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?outline&outline-labels');
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
  await page.getByRole('tab', { name: '目录', exact: true }).click();
  const outline = page.getByRole('navigation', { name: '本文目录', exact: true });
  await expect(outline.getByText('45 个锚点', { exact: true })).toBeVisible();
  const first = outline.getByRole('button', { name: 'PiAgent：从最小编码循环到持久 Agent Harness', exact: true });
  const third = outline.getByRole('button', { name: '1.2 发布版本与运行接口', exact: true });
  await expect(first.locator('..')).toHaveAttribute('data-outline-level', '0');
  await expect(third.locator('..')).toHaveAttribute('data-outline-level', '2');
  expect(
    await first.locator('.document-outline-label').evaluate(element => {
      return (
        element.scrollWidth > element.clientWidth &&
        element.getBoundingClientRect().right <=
          element.closest('.document-outline-panel')!.getBoundingClientRect().right
      );
    }),
  ).toBe(true);
  await outline.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  const last = outline.getByRole('button', { name: '章节 45', exact: true });
  await last.click();
  await expect(last).toHaveAttribute('aria-current', 'location');
  await expect(last).toBeInViewport();
  // Move in the article itself; the outline must follow its current section.
  await page.locator('.document-editor-content [data-blockid="section-20"]').evaluate(element => {
    window.scrollBy({ top: element.getBoundingClientRect().top - innerHeight / 2, behavior: 'instant' });
  });
  const current = outline.getByRole('button', { name: '章节 21', exact: true });
  await expect(current).toHaveAttribute('aria-current', 'location');
  await expect(current).toBeInViewport();
  await expect(current).toHaveCSS('background-color', 'rgb(230, 244, 241)');
  expect(await outline.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await page.screenshot({ path: '/private/tmp/navigation-actual-outline-1600.png' });
});
