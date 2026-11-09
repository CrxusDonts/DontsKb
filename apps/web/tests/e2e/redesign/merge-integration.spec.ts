import { expect, test } from '@playwright/test';

const shots = process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign';
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('media headers align to the block edge without obsolete control gutters', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/nodes-fidelity.html');
  for (const selector of ['.diagram-block-toolbar', '.mermaid-block .code-block-toolbar', '.html-block-toolbar']) {
    const header = page.locator(selector).first();
    await expect(header).toBeVisible();
    const padding = await header.evaluate(element => Number.parseFloat(getComputedStyle(element).paddingLeft));
    expect(padding).toBeLessThanOrEqual(12);
  }
  await page.screenshot({ path: `${shots}/media-headers.png`, fullPage: true, animations: 'disabled' });
});

test('export focuses search and starts without descendants', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?export-dialog');
  await page.getByRole('button', { name: '选择要导出的页面' }).click();
  const dialog = page.getByRole('dialog', { name: '导出 Markdown 与附件' });
  await expect(dialog.getByRole('searchbox')).toBeFocused();
  await expect(dialog.getByRole('checkbox', { name: '包含子页面' })).not.toBeChecked();
  await page.screenshot({ path: `${shots}/export-dialog.png`, animations: 'disabled' });
});

test('hovered and touch media controls leave the header readable', async ({ page, browser }) => {
  const check = async (target: typeof page) => {
    await target.goto('/tests/e2e/fixtures/nodes-fidelity.html');
    await expect(target.getByRole('img', { name: 'Mermaid 图表', exact: true })).toBeVisible();
    await target.getByRole('img', { name: 'Mermaid 图表', exact: true }).evaluate(async image => {
      await (image as HTMLImageElement).decode();
    });
    const frame = target
      .locator('.image-presentation-frame')
      .filter({ has: target.locator('.diagram-block-toolbar') })
      .first();
    await frame.hover();
    const tools = frame.locator('.image-presentation-tools');
    await expect(tools).toBeVisible();
    const a = (await tools.boundingBox())!;
    const b = (await frame.locator('.diagram-block-toolbar').boundingBox())!;
    expect(a.y + a.height <= b.y || a.y >= b.y + b.height || a.x + a.width <= b.x || a.x >= b.x + b.width).toBe(true);
  };
  await check(page);
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 800 } });
  try {
    await check(await context.newPage());
  } finally {
    await context.close();
  }
});
