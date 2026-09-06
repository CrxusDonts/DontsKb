import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { bearerHeaders, signInThroughUi } from './support/auth';

test('creates, edits and reloads a 500-block Chinese document larger than 100 KiB', async ({ page }, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);

  const body = {
    title: `长文档检查 ${randomUUID()}`,
    content: { type: 'doc', content: Array.from({ length: 500 }, (_, index) => ({
      type: 'paragraph', attrs: { blockId: randomUUID() },
      content: [{ type: 'text', text: `第 ${index + 1} 段：知识库长文档编辑验证。稳定的块身份、连续输入和可恢复保存。` }],
    })) },
  };
  expect(Buffer.byteLength(JSON.stringify(body))).toBeGreaterThan(100 * 1024);
  const response = await page.request.post('/api/v1/documents', {
    headers: bearerHeaders(accessToken),
    data: body,
  });
  expect(response.status()).toBe(201);
  const document = await response.json() as { id: string };
  await page.goto(`/documents/${document.id}`);
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
  await expect(editor.locator('p')).toHaveCount(500);
  const first = editor.locator('p').first();
  await first.click();
  await page.keyboard.press('Home');
  await page.keyboard.type('long-document-save-check ');
  await expect(first).toContainText('long-document-save-check');
  await expect(page.getByLabel('Save status', { exact: true })).toHaveText('已保存');
  await page.reload();
  await expect(editor.locator('p')).toHaveCount(500);
  await expect(editor.locator('p').first()).toContainText('long-document-save-check');
  await expect(editor.locator('p').first()).toHaveAttribute('data-blockid', body.content.content[0]!.attrs.blockId);
});
