import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';

test('keeps the assistant and composer in view while reading a long article', async ({ page }, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  const response = await api.post('/api/v1/documents', {
    data: {
      title: `助手长文布局 ${randomUUID()}`,
      content: {
        type: 'doc',
        content: Array.from({ length: 160 }, (_, index) => ({
          type: 'paragraph',
          attrs: { blockId: randomUUID() },
          content: [{ type: 'text', text: `第 ${index + 1} 段：阅读长文章时，助手和输入区应始终在视口内。` }],
        })),
      },
    },
  });
  expect(response.status()).toBe(201);
  const document = (await response.json()) as { id: string };
  await page.goto(`/documents/${document.id}`);
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true }).locator('p')).toHaveCount(160);
  for (const width of [1440, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: '助手', exact: true }).click();
    const panel = page.locator('.agent-panel');
    await expect(panel).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 1800));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1500);
    await expect.poll(async () => Math.round((await panel.boundingBox())?.y ?? -999)).toBe(0);
    const input = page.getByRole('textbox', { name: '给助手的问题' });
    const send = page.getByRole('button', { name: '发送', exact: true });
    for (const control of [input, send]) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(900);
    }
    await page.screenshot({ path: testInfo.outputPath(`assistant-long-document-${width}.png`) });
    await page.getByRole('button', { name: '关闭助手', exact: true }).click();
  }
});
