import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite in-memory editor fixture.');

for (const theme of ['light', 'dark']) {
  test(`diagram viewer uses the workspace surface in ${theme} mode`, async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid&readonly');
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const flow = page.locator('[data-blockid="diagram-flow"]');
    await expect(flow.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    const trigger = flow.getByRole('button', { name: '放大查看：Mermaid 图表' });
    await trigger.click();
    const viewer = page.getByRole('dialog', { name: 'Mermaid 图表' });
    await expect(viewer).toBeVisible();
    const colors = await viewer.evaluate(el => ({
      surface: getComputedStyle(el).backgroundColor,
      canvas: getComputedStyle(el.querySelector('.image-viewer-canvas')!).backgroundColor,
    }));
    expect(colors.canvas).toBe(colors.surface);
    await viewer.getByRole('button', { name: '放大', exact: true }).click();
    await viewer.getByRole('button', { name: '适应窗口', exact: true }).click();
    await viewer.getByRole('button', { name: '关闭查看器' }).click();
    await expect(trigger).toBeFocused();
  });
}

test('renders multiple diagrams, edits source, preserves undo and recovers from invalid syntax', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid');
  const flow = page.locator('[data-blockid="diagram-flow"]');
  const sequence = page.locator('[data-blockid="diagram-sequence"]');
  for (const block of [flow, sequence]) {
    const image = block.getByRole('img', { name: 'Mermaid 图表' });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
  await flow.getByRole('button', { name: 'Mermaid 更多操作' }).click();
  await page.getByRole('menuitem', { name: '查看 Mermaid 源码', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeFocused();
  const code = flow.locator('pre code');
  await expect(code).toBeVisible();
  await page.keyboard.down('Shift');
  for (let index = 0; index < 'flowchart TB'.length; index++) await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.insertText('flowchart LR');
  await flow.getByRole('radio', { name: '查看图表' }).click();
  await expect(flow.getByRole('img')).toBeVisible();
  await flow.getByRole('radio', { name: '查看源码' }).click();
  await expect(code).toContainText('flowchart LR');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(code).toContainText('flowchart TB');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(code).toContainText('flowchart LR');
  const broken = page.locator('[data-blockid="diagram-invalid"]');
  await expect(broken.getByRole('alert')).toContainText('无法渲染');
  await broken.getByRole('radio', { name: '查看源码' }).click();
  await page.keyboard.down('Shift');
  for (let index = 0; index < 'flowchart LR\n A[broken'.length; index++) await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.insertText('flowchart LR; C[修正] --> D[完成]');
  await broken.getByRole('radio', { name: '查看图表' }).click();
  await expect(broken.getByRole('img')).toBeVisible();
  await expect(broken.getByRole('alert')).toHaveCount(0);
  await broken.getByRole('radio', { name: '查看源码' }).click();
  await page.keyboard.press('ControlOrMeta+Enter');
  await page.keyboard.type('Exit code');
  await expect(
    page.getByRole('textbox', { name: '正文编辑器', exact: true }).locator('p').filter({ hasText: 'Exit code' }),
  ).toBeVisible();
});

test('read-only diagrams fit a narrow viewport and source remains available', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid&readonly');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  const flow = page.locator('[data-blockid="diagram-flow"]');
  await expect(flow.getByRole('img')).toBeVisible();
  await expect
    .poll(() => flow.getByRole('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  expect(await flow.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(flow.getByRole('combobox')).toHaveCount(0);
  await flow.getByRole('radio', { name: '查看源码' }).click();
  await expect(flow.locator('pre code')).toContainText('flowchart TB');
  await expect(editor).toHaveAttribute('contenteditable', 'false');
});

for (const id of ['diagram-tall', 'diagram-wide', 'diagram-small']) {
  test(`${id} scales to the resized block and preserves source access while editing`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid');
    const block = page.locator(`[data-blockid="${id}"]`);
    const image = block.getByRole('img', { name: 'Mermaid 图表' });
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const sourceUrl = await image.getAttribute('src');
    const fitSize = async () =>
      image.evaluate(async (img: HTMLImageElement) => {
        const svg = new DOMParser().parseFromString(await (await fetch(img.src)).text(), 'image/svg+xml');
        const viewBox = svg.documentElement
          .getAttribute('viewBox')!
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        const preview = img.closest('.mermaid-preview')!;
        const viewport = preview.closest('.media-block-viewport')!;
        const padding = getComputedStyle(preview);
        const width =
          viewport.clientWidth -
          parseFloat(padding.paddingLeft) -
          parseFloat(padding.paddingRight) -
          parseFloat(padding.borderLeftWidth) -
          parseFloat(padding.borderRightWidth);
        const height =
          viewport.clientHeight -
          parseFloat(padding.paddingTop) -
          parseFloat(padding.paddingBottom) -
          parseFloat(padding.borderTopWidth) -
          parseFloat(padding.borderBottomWidth);
        const expectedScale = Math.min(width / viewBox[2]!, height / viewBox[3]!);
        const rect = img.getBoundingClientRect();
        // object-fit 会把整张图缩放到图片实际绘制区域内。
        const actualScale = Math.min(rect.width / viewBox[2]!, rect.height / viewBox[3]!);
        return {
          width: viewBox[2]! * actualScale,
          height: viewBox[3]! * actualScale,
          fillsAvailableSpace: Math.abs(actualScale / expectedScale - 1) < 0.01,
          contained: rect.width <= width + 1 && rect.height <= height + 1,
        };
      });
    const resize = async (width: '25%' | '100%', height: number) => {
      await block.hover();
      await block.getByLabel('Mermaid设置', { exact: true }).click();
      const settings = page.getByRole('dialog', { name: 'Mermaid尺寸与对齐' });
      await settings.getByRole('button', { name: width, exact: true }).click();
      await expect
        .poll(async () => {
          const frame = (await block.locator('.image-presentation-frame').boundingBox())!;
          const row = (await block.locator('.image-presentation').boundingBox())!;
          return Math.round((frame.width / row.width) * 100);
        })
        .toBe(parseInt(width, 10));
      const input = settings.getByRole('spinbutton', { name: 'Mermaid块高度', exact: true });
      await input.fill(String(height));
      await input.press('Enter');
      await input.press('Escape');
      await expect(image).toBeVisible();
      await expect
        .poll(async () => Math.round((await block.locator('.image-presentation-frame').boundingBox())!.height))
        .toBe(height);
      await expect.poll(() => fitSize()).toMatchObject({ fillsAvailableSpace: true, contained: true });
    };

    await resize('25%', 360);
    const small = await fitSize();
    await resize('100%', 900);
    const large = await fitSize();
    expect(large.width).toBeGreaterThan(small.width * 2);
    expect(large.height).toBeGreaterThan(small.height * 2);
    await expect(image).toHaveAttribute('src', sourceUrl!);
    await expect.poll(() => fitSize()).toMatchObject({ fillsAvailableSpace: true, contained: true });
    await expect(block.getByRole('button', { name: '拖动调整Mermaid高度' })).toBeVisible();
    await block.getByRole('button', { name: '放大查看：Mermaid 图表', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: 'Mermaid 图表', exact: true });
    await expect(viewer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await block.getByRole('button', { name: 'Mermaid 更多操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '查看嵌入式 Mermaid DSL 片段', exact: true }).click();
    await expect(block.locator('pre code')).toBeVisible();
  });
}

for (const viewport of [
  { width: 1280, height: 800, readonly: false },
  { width: 390, height: 844, readonly: true },
  { width: 844, height: 390, readonly: true },
]) {
  test(`whole diagrams fit the reading preview without enlarging small diagrams (${viewport.width}×${viewport.height})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto(`/tests/e2e/fixtures/editor-controls.html?mermaid${viewport.readonly ? '&readonly' : ''}`);
    for (const id of ['diagram-small', 'diagram-tall', 'diagram-wide']) {
      const block = page.locator(`[data-blockid="${id}"]`);
      const image = block.getByRole('img', { name: 'Mermaid 图表' });
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
        .toBe(true);
      const size = await image.evaluate(async (img: HTMLImageElement) => {
        const svg = new DOMParser().parseFromString(await (await fetch(img.src)).text(), 'image/svg+xml');
        const viewBox = svg.documentElement
          .getAttribute('viewBox')!
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        const preview = img.closest('.mermaid-preview')!;
        const box = img.getBoundingClientRect();
        const container = preview.getBoundingClientRect();
        return {
          width: box.width,
          height: box.height,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          sourceAspectRatio: viewBox[2]! / viewBox[3]!,
          inside:
            box.left >= container.left &&
            box.right <= container.right &&
            box.top >= container.top &&
            box.bottom <= container.bottom,
          scrolls: preview.scrollWidth > preview.clientWidth + 1 || preview.scrollHeight > preview.clientHeight + 1,
        };
      });
      expect(size.height).toBeLessThanOrEqual(Math.min(480, viewport.height * 0.6) + 1);
      expect(size.width).toBeLessThanOrEqual(size.naturalWidth + 1);
      expect(size.height).toBeLessThanOrEqual(size.naturalHeight + 1);
      // 用 SVG 的精确尺寸比较，不使用浏览器取整后的固有尺寸。
      expect(Math.abs(size.height - size.width / size.sourceAspectRatio)).toBeLessThanOrEqual(1);
      expect(size.inside).toBe(true);
      expect(size.scrolls).toBe(false);
    }
    const tall = page.locator('[data-blockid="diagram-tall"]');
    await tall.getByRole('radio', { name: '查看源码' }).click();
    const source = await tall.locator('pre code').textContent();
    await tall.getByRole('radio', { name: '查看图表' }).click();
    await tall.getByRole('button', { name: '放大查看：Mermaid 图表', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: 'Mermaid 图表', exact: true });
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole('button', { name: '适应窗口', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await viewer.getByRole('button', { name: '原始大小', exact: true }).click();
    await expect(viewer.getByRole('button', { name: '原始大小', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => viewer.getByRole('img').evaluate((img: HTMLImageElement) => img.getBoundingClientRect().height))
      .toBeGreaterThan(viewport.height);
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(tall.getByRole('button', { name: '放大查看：Mermaid 图表', exact: true })).toBeFocused();
    await tall.getByRole('radio', { name: '查看源码' }).click();
    await expect(tall.locator('pre code')).toHaveText(source!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
