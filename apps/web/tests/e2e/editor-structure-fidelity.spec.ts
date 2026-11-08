import { openDetails } from './support/shell';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const width of [1600, 1280, 375]) {
  test(`structured editor and special blocks share the designed paper at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/v1/assets/config', route => route.fulfill({ json: { htmlPreviewMode: 'sandbox' } }));
    await page.goto('/tests/e2e/fixtures/editor-controls.html?fidelity&view-mode');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    const callout = editor.locator('[data-blockid="structure-callout"]');
    await callout.getByRole('button', { name: '切换为警告框' }).click();
    await expect(callout).toHaveAttribute('data-callout-kind', 'warning');
    await expect(callout.locator('[data-blockid="structure-callout-text"]')).toContainText('先写清楚问题');
    await callout.getByRole('button', { name: '切换为提示框' }).click();
    const columns = editor.locator('[data-blockid="structure-columns"]');
    await columns.getByRole('button', { name: '分栏 50 : 50' }).click();
    await expect(columns.getByRole('button', { name: '分栏 50 : 50' })).toHaveAttribute('aria-pressed', 'true');
    await columns.getByRole('button', { name: '分栏 60 : 40' }).click();
    await expect(columns.locator('.editor-column').first()).toHaveCSS('border-radius', '12px');
    const threeColumns = editor.locator('[data-blockid="structure-three-columns"]');
    await expect(threeColumns.locator('.editor-column')).toHaveCount(3);
    await expect(threeColumns).toContainText('问题');
    await expect(threeColumns).toContainText('证据');
    await expect(threeColumns).toContainText('结论');
    const mermaid = editor.locator('[data-blockid="mermaid"]');
    await expect(mermaid.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    await mermaid.getByRole('button', { name: 'Mermaid 更多操作' }).click();
    await page.getByRole('menuitem', { name: '查看嵌入式 Mermaid DSL 片段' }).click();
    await expect(mermaid.locator('pre code')).toBeVisible();
    await expect(mermaid.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    await expect(editor.locator('[data-blockid="drawio"]').getByRole('img')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await editor.locator('[data-blockid="structure-intro"]').scrollIntoViewIfNeeded();
    if (width >= 1280) {
      await openDetails(page);
      await expect(page.getByRole('tab', { name: '目录', exact: true })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('complementary', { name: '页面详情', exact: true })).toHaveCSS('width', '340px');
      await expect
        .poll(() =>
          page
            .locator('.context-panel')
            .evaluate(el => el.getAnimations().every(animation => animation.playState === 'finished')),
        )
        .toBe(true);
      if (width === 1280) {
        await page.getByRole('button', { name: '关闭页面详情面板', exact: true }).click();
        await expect(page.getByRole('complementary', { name: '页面详情', exact: true })).not.toBeVisible();
      }
    }
    await page.screenshot({
      path: `${process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign'}/editor-fidelity-structure-${width}.png`,
    });
    await mermaid.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign'}/editor-fidelity-diagrams-${width}.png`,
    });
  });
}
