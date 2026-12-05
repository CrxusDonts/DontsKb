import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated in-memory fixture');
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});
for (const width of [375, 1280]) {
  test(`history review preserves selection, explicit restore and focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/document-review.html');
    const trigger = page.getByRole('button', { name: '打开对比审阅' });
    await trigger.click();
    const review = page.getByRole('dialog', { name: '历史版本审阅', exact: true });
    if (width < 768) await expect(review.getByRole('combobox', { name: '选择历史版本' })).toContainText('修订 12');
    else await expect(review.getByRole('button', { name: /补充知识整理的流程/ })).toBeVisible();
    await review.getByRole('radio', { name: '全文', exact: true }).click();
    await expect(review.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');
    await review.getByRole('radio', { name: '差异', exact: true }).click();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expectNoHorizontalOverflow(page);
    if (width === 1280) {
      const layout = await review
        .locator('.history-review-body')
        .evaluate(e => getComputedStyle(e).gridTemplateColumns);
      expect(layout.split(' ')).toHaveLength(2);
    }
    await page.screenshot({
      path: `${process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign'}/history-${width}.png`,
      animations: 'disabled',
    });
    await review.getByRole('button', { name: '恢复此版本', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: '恢复历史版本？', exact: true });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '取消', exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(review.getByRole('button', { name: '恢复此版本', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(review).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await review.getByRole('button', { name: '返回当前正文', exact: true }).click();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.getByRole('button', { name: '恢复此版本', exact: true }).click();
    await page.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect(review.getByRole('button', { name: '返回当前正文' })).toBeEnabled();
    await review.getByRole('button', { name: '返回当前正文' }).click();
    await expect(page.getByRole('status').filter({ hasText: '已恢复修订12' })).toBeVisible();
  });
  test(`search result supports keyboard open at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/document-review.html?view=search');
    const input = page.getByRole('combobox', { name: '搜索页面、卡片或命令' });
    await expect(input).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(1);
    await input.press('ArrowDown');
    await expect(page.getByRole('option')).toHaveAttribute('aria-selected', 'true');
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: `${process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign'}/search-${width}.png`,
      animations: 'disabled',
    });
    await input.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('status')).toHaveText('已打开knowledge');
  });
  test(`trash restore uses listed revision at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/document-review.html?view=trash');
    await expect(page.getByRole('button', { name: '恢复未整理的知识材料', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: `${process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign'}/trash-${width}.png`,
      animations: 'disabled',
    });
    await page.getByRole('button', { name: '恢复未整理的知识材料', exact: true }).click();
    await expect(page.getByText('回收站中没有页面。')).toBeVisible();
  });
}

test('successful restore retains review focus while its history refresh is delayed', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/document-review.html?slow-refresh');
  await page.getByRole('button', { name: '打开对比审阅' }).click();
  const review = page.getByRole('dialog', { name: '历史版本审阅', exact: true });
  const restore = review.getByRole('button', { name: '恢复此版本', exact: true });
  await expect(restore).toBeEnabled();
  await restore.click();
  await page.getByRole('button', { name: '确认恢复', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '恢复历史版本？', exact: true })).toBeHidden();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'reviewFixtureAudit').refreshWaiting)).toBe(true);
  await expect(restore).toBeDisabled();
  await expect(review).toBeFocused();
  await page.evaluate(() => Reflect.get(window, 'reviewFixtureAudit').releaseRefresh());
  await expect(restore).toBeEnabled();
  await expect(restore).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`conflict compares full snapshots and differences before choosing an action at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/document-review.html?view=conflict');
    const dialog = page.getByRole('dialog', { name: '保存冲突', exact: true });
    await expect(dialog.getByRole('textbox', { name: '本设备未同步的修改只读预览' })).toHaveAttribute(
      'contenteditable',
      'false',
    );
    await dialog.getByRole('radio', { name: '差异', exact: true }).click();
    await expect(dialog.getByLabel('本机草稿差异')).toContainText('服务器版本 → 本机草稿');
    const removed = dialog.locator('.version-comparison-before').first();
    await expect(removed).toHaveCSS('background-color', /^rgba\(194, 69, 45, 0\.1(09\d*|1)\)$/);
    await expect(removed.locator('p')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(dialog.locator('.version-comparison-after').first()).toHaveCSS(
      'background-color',
      /^rgba\(63, 125, 88, 0\.1(09\d*|1)\)$/,
    );
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: `${process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign'}/conflict-${width}.png`,
    });
    await dialog.getByRole('button', { name: '将本机修改另存为新页面' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText('本机修改已另存');
  });
}

test('long version summaries wrap inside the mobile version picker', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/tests/e2e/fixtures/document-review.html?long-version');
  await page.getByRole('button', { name: '打开对比审阅' }).click();
  await page.getByRole('combobox', { name: '选择历史版本' }).click();
  const list = page.getByRole('listbox');
  await expect(list).toBeVisible();
  const bounds = (await list.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
  await expect(list.getByRole('option')).toContainText('手机菜单中的换行与选择行为');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox', { name: '选择历史版本' })).toBeFocused();
});
