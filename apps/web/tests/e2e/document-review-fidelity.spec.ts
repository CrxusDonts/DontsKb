import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated in-memory fixture');
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});
for (const width of [375, 1280]) {
  test(`history review preserves selection, explicit restore and focus at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/document-review.html');
    const trigger = page.getByRole('button', { name: '打开版本审阅' });
    await trigger.click();
    const review = page.getByRole('dialog', { name: '历史版本审阅', exact: true });
    await expect(review.getByRole('button', { name: /补充知识整理的流程/ })).toBeVisible();
    await review.getByRole('tab', { name: '历史全文预览', exact: true }).click();
    await expect(review.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');
    await review.getByRole('tab', { name: '差异对比', exact: true }).click();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expectNoHorizontalOverflow(page);
    if (width === 1280) {
      const layout = await review
        .locator('.history-review-body')
        .evaluate(e => getComputedStyle(e).gridTemplateColumns);
      expect(layout.split(' ')).toHaveLength(2);
    }
    await page.screenshot({ path: info.outputPath(`history-${width}.png`), animations: 'disabled' });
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
    await expect(page.getByRole('status').filter({ hasText: '已恢复修订12' })).toBeVisible();
  });
  test(`search result supports keyboard open at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/document-review.html?view=search');
    const input = page.getByRole('combobox', { name: '搜索页面、卡片或命令' });
    await expect(input).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(1);
    await input.press('ArrowDown');
    await expect(page.getByRole('option')).toHaveAttribute('aria-selected', 'true');
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`search-${width}.png`), animations: 'disabled' });
    await input.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('status')).toHaveText('已打开knowledge');
  });
  test(`trash restore uses listed revision at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/document-review.html?view=trash');
    await expect(page.getByRole('button', { name: '恢复未整理的知识材料', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`trash-${width}.png`), animations: 'disabled' });
    await page.getByRole('button', { name: '恢复未整理的知识材料', exact: true }).click();
    await expect(page.getByText('回收站中没有页面。')).toBeVisible();
  });
}

test('successful restore retains review focus while its history refresh is delayed', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/document-review.html?slow-refresh');
  await page.getByRole('button', { name: '打开版本审阅' }).click();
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

test('W02 integrated reading shell keeps original 256/606/370 geometry at 1280px', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?workspace&stitch-preview');
  await page.getByRole('button', { name: '助手', exact: true }).click();
  await expect(page.locator('.agent-panel')).toBeVisible();
  await expect
    .poll(() => page.locator('.agent-panel').evaluate(e => Math.round(e.getBoundingClientRect().width)))
    .toBe(370);
  await expect
    .poll(() => page.locator('.agent-panel').evaluate(e => Math.round(e.getBoundingClientRect().x)))
    .toBe(910);
  const geometry = await page.evaluate(() =>
    Object.fromEntries(
      ['.page-tree', '.writing-canvas', '.agent-panel'].map(selector => {
        const node = document.querySelector(selector)!;
        const rect = node.getBoundingClientRect();
        return [
          selector,
          { x: Math.round(rect.x), width: Math.round(rect.width), padding: getComputedStyle(node).paddingLeft },
        ];
      }),
    ),
  );
  expect(geometry['.page-tree']?.width).toBe(256);
  expect(geometry['.writing-canvas']).toEqual({ x: 280, width: 606, padding: '32px' });
  expect(geometry['.agent-panel']?.x).toBe(910);
  await expectNoHorizontalOverflow(page);
  await expect(page.locator('.writing-canvas .code-block pre')).toHaveCSS('background-color', 'rgb(28, 34, 33)');
  await expect(page.locator('.writing-canvas .code-block-toolbar')).toHaveCSS('background-color', 'rgb(23, 28, 27)');
  await page.screenshot({ path: info.outputPath('reader-assistant-integrated-1280.png'), animations: 'disabled' });
});
