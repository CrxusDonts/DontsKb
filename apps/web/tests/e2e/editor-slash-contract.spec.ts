import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated editor fixture.');

for (const [query, language] of [
  ['chart', 'dontskb-chart'],
  ['metrics', 'dontskb-metrics'],
  ['timeline', 'dontskb-timeline'],
  ['tabs', 'dontskb-tabs'],
]) {
  test(`slash menu inserts and undoes ${language}`, async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const body = page.getByRole('textbox', { name: '正文编辑器' });
    await body.locator('p').last().click();
    await page.keyboard.press('ControlOrMeta+ArrowRight');
    await page.keyboard.type('/' + query);
    await page.keyboard.press('Enter');
    const block = body.locator(`[data-language="${language}"][data-blockid]`);
    await expect(block).toBeVisible();
    await expect(body.locator('[data-blockid="last"]')).toHaveText('Last paragraph');
    expect(JSON.parse((await block.locator('code').textContent()) ?? '')).toEqual(expect.any(Object));
    await body.press('ControlOrMeta+z');
    await expect(block).toHaveCount(0);
  });
}

for (const outcome of ['cancel', 'stale']) {
  test(`a ${outcome} file selection preserves the slash command`, async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const body = page.getByRole('textbox', { name: '正文编辑器' });
    await body.locator('p').last().click();
    await page.keyboard.press('ControlOrMeta+ArrowRight');
    await page.keyboard.type('/image');
    const next = page.waitForEvent('filechooser');
    await page.getByRole('option', { name: /图片/ }).click();
    const chooser = await next;
    await expect(body).toContainText('/image');
    if (outcome === 'cancel') {
      await page.locator('input[data-asset-kind="image"]').dispatchEvent('cancel');
      await expect(body).toContainText('/image');
    } else {
      const command = body.locator('p').filter({ hasText: '/image' });
      await command.evaluate(paragraph => {
        const text = Array.from(paragraph.childNodes).find(node => node.textContent?.includes('/image'))!;
        const offset = text.textContent!.indexOf('/image') + 2;
        (paragraph.closest('[contenteditable]') as HTMLElement).focus();
        document.getSelection()!.setBaseAndExtent(text, offset, text, offset);
      });
      await page.keyboard.insertText('X');
      await expect(command).toHaveCount(0);
      await expect(body).toContainText('/iXmage');
      await chooser.setFiles({ name: 'untouched.png', mimeType: 'image/png', buffer: Buffer.from('png') });
      await expect(body).toContainText('/iXmage');
    }
    await expect(page.getByRole('status', { name: '图片上传状态' })).toHaveCount(0);
  });
}
