import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite source fixture.');
for (const width of [1440, 375, 320]) {
  test(`empty text blocks keep their hint inside the editable content at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?blocks');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    for (const id of [
      'empty-paragraph',
      'empty-h1',
      'empty-h2',
      'empty-h3',
      'empty-quote',
      'empty-bullet',
      'empty-ordered',
      'empty-task',
      'empty-callout',
    ]) {
      const block = editor.locator(`[data-blockid="${id}"]`);
      await block.click();
      await expect
        .poll(() => block.evaluate(el => getComputedStyle(el, '::before').content), {
          message: `${id} should show its writing hint`,
        })
        .toContain('输入 /');
      await page.keyboard.type('x');
      await expect(block).toHaveText('x');
      expect(await block.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none');
      await page.keyboard.press('Backspace');
      await expect(block).toHaveText('');
    }
    await expect(editor.locator('.code-block-toolbar, .callout-toolbar').first()).toBeAttached();
    expect(
      await editor
        .locator('[data-placeholder]')
        .evaluateAll(elements =>
          elements.some(
            el =>
              el.querySelector('.code-block-toolbar, .callout-toolbar') !== null &&
              getComputedStyle(el, '::before').content.includes('输入 /'),
          ),
        ),
    ).toBe(false);
  });

  test(`long content and asset failures remain inside their blocks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?blocks');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await expect(editor.getByRole('img', { name: '示例图片.svg' })).toBeVisible();
    await expect(editor.locator('.asset-image [role="alert"]')).toContainText('无法加载图片');
    await editor.getByRole('button', { name: /^下载 / }).click();
    await expect(editor.locator('.asset-attachment [role="alert"]')).toContainText('下载失败');
    const attachment = editor.locator('.asset-attachment');
    const errorBox = (await attachment.getByRole('alert').boundingBox())!;
    const filenameBox = (await attachment.locator('strong').boundingBox())!;
    expect(errorBox.y, 'download errors should have a separate row').toBeGreaterThanOrEqual(
      filenameBox.y + filenameBox.height,
    );
    expect(
      (await attachment.getByRole('button').boundingBox())!.y,
      'download action should remain beside the filename',
    ).toBeLessThan(filenameBox.y + filenameBox.height);
    expect(
      await attachment.getByRole('button').evaluate(el => {
        const range = document.createRange();
        // Count text lines, rather than counting the icon as another line.
        const label = Array.from(el.childNodes).find(
          node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        );
        if (!label) throw new Error('Expected download button text');
        range.selectNodeContents(label);
        return range.getClientRects().length;
      }),
      'download button label should stay on one line',
    ).toBe(1);
    for (const selector of [
      '.code-block',
      '.callout',
      '.asset-image',
      '.asset-attachment',
      '[data-blockid="long-text"]',
    ]) {
      const blocks = editor.locator(selector);
      for (const block of await blocks.all()) {
        expect(
          await block.evaluate(el => {
            const content = el.matches('.asset-image') ? el.querySelector('.media-block-viewport')! : el;
            return content.scrollWidth <= content.clientWidth + 1;
          }),
          `${selector} should contain its content`,
        ).toBe(true);
      }
    }
    const pre = editor.locator('.code-block pre').last();
    expect(await pre.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('read-only blocks omit writing hints and editable controls', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?blocks&readonly');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await expect(editor.locator('[data-placeholder]')).toHaveCount(0);
  await expect(editor.locator('select, input[type="text"]')).toHaveCount(0);
  const checkbox = editor.getByRole('checkbox');
  await checkbox.click();
  await expect(checkbox).not.toBeChecked();
  await expect(editor.getByRole('button', { name: '移除提示框' })).toHaveCount(0);
});
