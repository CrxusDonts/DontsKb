import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({
        sessionId: 'nodes-fixture',
        refreshToken: 'fixture-refresh',
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      }),
    ),
  );
  await page.route('**/api/v1/auth/refresh', route =>
    route.fulfill({
      json: {
        tokenType: 'Bearer',
        accessToken: 'fixture-access',
        refreshToken: 'fixture-refresh',
        expiresIn: 900,
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      },
    }),
  );
  await page.route('**/api/v1/assets/config', route =>
    route.fulfill({ json: { directUpload: false, htmlExcludedOrigins: [] } }),
  );
});
test('special nodes render real diagrams, expose source and keep pending Draw.io edits protected', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/nodes-fidelity.html');
  const mermaid = page.locator('[data-blockid="mermaid"]');
  const image = mermaid.getByRole('img', { name: 'Mermaid 图表' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  const download = page.waitForEvent('download');
  await mermaid.getByRole('button', { name: 'Mermaid 更多操作' }).click();
  await page.getByRole('menuitem', { name: '导出 SVG' }).click();
  expect((await download).suggestedFilename()).toBe('diagram.svg');
  await mermaid.getByRole('button', { name: 'Mermaid 更多操作' }).click();
  await page.getByRole('menuitem', { name: '查看嵌入式 Mermaid DSL 片段' }).click();
  await expect(mermaid.locator('pre code')).toBeVisible();
  await expect(image).toBeVisible();
  await mermaid.getByRole('button', { name: '收起 Mermaid DSL 片段' }).click();
  await expect(mermaid.locator('pre code')).toBeHidden();
  await mermaid.getByRole('button', { name: '查看源码', exact: true }).click();
  await expect(mermaid.locator('pre code')).toBeVisible();
  await mermaid.getByRole('button', { name: '查看图表', exact: true }).click();
  await expect(image).toBeVisible();
  const drawio = page.locator('[data-blockid="drawio"]');
  await expect(drawio.getByRole('img')).toBeVisible();
  await drawio.getByRole('button', { name: '在内嵌画板中编辑' }).click();
  const frame = page.frameLocator('iframe[title="Draw.io 图表画布"]');
  await expect(frame.locator('#loaded')).toContainText('mxGraphModel');
  await frame.getByRole('button', { name: '修改画布' }).click();
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '图表修改尚未保存' })).toBeVisible();
  await page.getByRole('button', { name: '继续编辑图表' }).click();
  await expect(page.getByRole('dialog', { name: '图表编辑器' })).toBeVisible();
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '仍然离开' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const html = page.locator('[data-blockid="html"]');
  await html.scrollIntoViewIfNeeded();
  await expect(html.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  await html.getByRole('button', { name: '源码', exact: true }).click();
  await expect(html.getByRole('textbox', { name: 'HTML 源码' })).toHaveValue(/交互式阅读示例/);
  await html.getByRole('button', { name: '预览', exact: true }).click();
  await expect(html.locator('iframe')).toBeVisible();
  await page.screenshot({ path: '/private/tmp/nodes-fidelity-desktop.png', fullPage: true });
});
test('special blocks keep their toolbars and content within a narrow paper', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto('/tests/e2e/fixtures/nodes-fidelity.html');
  await expect(page.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const id of ['mermaid', 'drawio', 'image', 'attachment', 'html'])
    expect(await page.locator(`[data-blockid="${id}"]`).evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(
      true,
    );
  const html = page.locator('[data-blockid="html"]');
  await html.scrollIntoViewIfNeeded();
  await expect(html.locator('iframe')).toBeVisible();
  await page.screenshot({ path: '/private/tmp/nodes-fidelity-narrow.png', fullPage: true });
});

for (const width of [375, 1280]) {
  test(`Draw.io uses a compact header with UI typography and content-sized canvas with serif prose at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?fidelity&view-mode');
    await page.locator('.writing-canvas').evaluate(el => {
      el.setAttribute('data-reading-font', 'serif');
    });
    const diagram = page.locator('[data-blockid="drawio"]');
    await expect(diagram.getByRole('img')).toBeVisible();
    await diagram.scrollIntoViewIfNeeded();
    const metrics = await diagram.evaluate(el => {
      const frame = el.querySelector('.image-presentation-frame')!;
      const canvas = el.querySelector('.diagram-block-canvas')!;
      return {
        gap: frame.getBoundingClientRect().bottom - canvas.getBoundingClientRect().bottom,
        font: getComputedStyle(el.querySelector('.diagram-block-toolbar')!).fontFamily,
        minHeight: getComputedStyle(canvas).minHeight,
      };
    });
    expect(metrics.gap).toBeLessThanOrEqual(2);
    expect(metrics.font).not.toMatch(/Songti|STSong|Georgia/);
    expect(metrics.minHeight).toBe('0px');
    await expect(diagram.locator('.diagram-block-footer, .diagram-edit-hint')).toHaveCount(0);
    const overflow = await diagram.evaluate(el => ({
      width: el.clientWidth,
      scroll: el.scrollWidth,
      outside: Array.from(el.querySelectorAll('*'))
        .filter(child => child.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)
        .map(child => ({ className: child.className, right: child.getBoundingClientRect().right })),
    }));
    expect(overflow.scroll, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.width + 1);
    await diagram.screenshot({ path: testInfo.outputPath('drawio-footer.png') });
  });
}

for (const fixture of ['nodes-fidelity.html', 'editor-controls.html?fidelity&view-mode']) {
  test(`reduced motion keeps the entire rendered Mermaid graph inside its exported viewBox (${fixture})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/tests/e2e/fixtures/${fixture}`);
    const image = page.getByRole('img', { name: 'Mermaid 图表' });
    await expect(image).toBeVisible();
    const bounds = await image.evaluate(async (element: HTMLImageElement) => {
      const source = await (await fetch(element.src)).text();
      const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
      const surface = document.createElement('div');
      surface.style.cssText = 'position:fixed;left:-100000px;visibility:hidden';
      surface.setAttribute('aria-hidden', 'true');
      surface.append(document.importNode(svg, true));
      document.body.append(surface);
      try {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const rendered = surface.querySelector('svg')!;
        const box = rendered.getBBox();
        const view = rendered.viewBox.baseVal;
        return {
          left: box.x - view.x,
          top: box.y - view.y,
          right: view.x + view.width - box.x - box.width,
          bottom: view.y + view.height - box.y - box.height,
        };
      } finally {
        surface.remove();
      }
    });
    for (const margin of Object.values(bounds)) expect(margin).toBeGreaterThanOrEqual(-1);
  });
}
