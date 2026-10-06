import { expect, test } from '@playwright/test';
import { syntaxSamples } from './fixtures/syntax-content';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses in-memory editor fixtures.');

for (const viewport of [
  { width: 3310, height: 1000 },
  { width: 1600, height: 900 },
  { width: 833, height: 790 },
  { width: 375, height: 812 },
  { width: 667, height: 375 },
]) {
  test(`sticky header covers the entire writing column at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?syntax');
    const header = page.locator('.workspace-topbar');
    await expect(header).toBeVisible();
    if (viewport.width >= 1440) await page.getByRole('button', { name: '展开页面详情' }).click();
    for (const collapsed of [false, true]) {
      if (collapsed) {
        if (viewport.width >= 720) await page.getByRole('button', { name: '收起页面列表' }).click();
        if (viewport.width >= 1440) await page.getByRole('button', { name: '收起页面详情' }).click();
      }
      await page.evaluate(() => window.scrollTo(0, 900));
      // Read both rectangles in the same frame; collapsing a panel can commit between tool calls.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const bar = document.querySelector('.workspace-topbar')!.getBoundingClientRect();
            const column = document.querySelector('.workspace-main')!.getBoundingClientRect();
            return (
              Math.abs(bar.top) < 1 &&
              Math.abs(bar.x - column.x) < 1 &&
              Math.abs(bar.width - column.width) < 1 &&
              [bar.x + 8, bar.right - 8].every(x =>
                Boolean(document.elementFromPoint(x, bar.top + bar.height / 2)?.closest('.workspace-topbar')),
              )
            );
          }),
        )
        .toBe(true);
      if (viewport.width >= 720) {
        await expect
          .poll(() =>
            page.evaluate(() => {
              const main = document.querySelector('.workspace-main')!;
              const column = main.getBoundingClientRect();
              const gutter = Number.parseFloat(getComputedStyle(main).paddingLeft);
              const controls = document.querySelector('.workspace-topbar-inner')!.getBoundingClientRect();
              const canvas = document.querySelector('.writing-canvas')!.getBoundingClientRect();
              return (
                Math.abs(controls.left - column.left - gutter) < 1 &&
                Math.abs(column.right - controls.right - gutter) < 1 &&
                canvas.width <= 893
              );
            }),
          )
          .toBe(true);
      }
      if (viewport.width < 720) {
        await header.getByLabel('更多页面操作').click();
        await expect(header.getByRole('button', { name: /页面详情/ })).toBeInViewport();
        await header.getByRole('button', { name: /页面详情/ }).focus();
        await page.keyboard.press('Escape');
        await expect(header.getByLabel('更多页面操作')).toBeFocused();
      } else await expect(header.getByRole('button', { name: /页面详情/ })).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }
  });
}

for (const readonly of [false, true]) {
  test(`code tokens are visibly colored in editable and historical content (readonly=${readonly})`, async ({
    page,
  }) => {
    await page.goto(`/tests/e2e/fixtures/editor-controls.html?syntax${readonly ? '&readonly' : ''}`);
    for (const [language, source] of syntaxSamples) {
      const block = page.locator(`[data-blockid="syntax-${language}"]`);
      if (language === 'mermaid') await block.getByRole('button', { name: '查看源码' }).click();
      await expect(block.locator('code')).toHaveText(source);
      await expect(block.locator('[class*="hljs-"]').first()).toBeVisible();
    }
    const code = page.locator('[data-blockid="syntax-typescript"]');
    const colors = await Promise.all(
      ['keyword', 'string', 'number', 'comment'].map(kind =>
        code
          .locator(`.hljs-${kind}`)
          .first()
          .evaluate(el => getComputedStyle(el).color),
      ),
    );
    expect(new Set(colors).size).toBe(4);
    if (!readonly) {
      const language = code.getByRole('combobox', { name: '代码语言' });
      await language.click();
      await page.getByRole('option', { name: '纯文本', exact: true }).click();
      await expect(code.locator('[class*="hljs-"]')).toHaveCount(0);
      await language.click();
      await page.getByRole('option', { name: 'TypeScript', exact: true }).click();
      await expect(code.locator('.hljs-keyword').first()).toBeVisible();
      await expect(code.locator('code')).toHaveText(syntaxSamples[0][1]);
    }
  });
}
