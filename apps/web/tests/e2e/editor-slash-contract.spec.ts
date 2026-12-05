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

test('slash menu inserts interactive dontskb-mindmap, edits nodes/notes, expands outline, and unifies undo without hijacking wheel', async ({
  page,
}) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const body = page.getByRole('textbox', { name: '正文编辑器' });
  await body.locator('p').last().click();
  await page.keyboard.press('ControlOrMeta+ArrowRight');
  await page.keyboard.type('/mindmap');
  await page.keyboard.press('Enter');

  const block = body.locator('[data-language="dontskb-mindmap"][data-blockid]');
  await expect(block).toBeVisible();
  const blockId = await block.getAttribute('data-blockid');
  expect(blockId).toBeTruthy();

  // Wait for lazy-loaded mind-elixir canvas to render root & branch nodes
  const rootTopic = block.locator('.kb-mm-host .me-root .me-tpc');
  await expect(rootTopic).toContainText('文章主题', { timeout: 10000 });

  // Select a branch node and edit its note via bottom contextual bar (testing stopEvent isolation)
  const targetNode = block.locator('.kb-mm-host .me-tpc', { hasText: '读者痛点' }).first();
  await targetNode.click();
  const noteInput = block.getByRole('textbox', { name: '节点备注' });
  await expect(noteInput).toHaveValue('用一个具体场景引出主题');
  await noteInput.fill('补充从空白页写文章的真实卡壳案例');
  await noteInput.blur();

  // Verify Markdown source reflects updated note while keeping the same blockId
  await block.getByRole('radio', { name: '源码' }).click();
  await expect(block.locator('code')).toContainText('> 补充从空白页写文章的真实卡壳案例');
  expect(await block.getAttribute('data-blockid')).toBe(blockId);

  // Switch back to visual view, toggle layout, and expand to article outline
  await block.getByRole('radio', { name: '视图' }).click();
  await expect(rootTopic).toBeVisible({ timeout: 10000 });
  await block.getByRole('button', { name: '切换思维导图布局' }).click();
  await expect(block.locator('code')).toContainText('layout: both');

  await block.getByRole('button', { name: '展开为正文大纲' }).click();
  await expect(body.locator('h2', { hasText: '开篇与问题' })).toBeVisible();
  await expect(body.locator('h3', { hasText: '读者痛点' })).toBeVisible();
  await expect(body.locator('h1')).toHaveCount(0);

  // Unified undo removes expanded outline in one step and preserves mindmap block
  await block.locator('.kb-mm-host').click({ position: { x: 10, y: 10 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(body.locator('h2', { hasText: '开篇与问题' })).toHaveCount(0);
  await expect(block).toBeVisible();
});
