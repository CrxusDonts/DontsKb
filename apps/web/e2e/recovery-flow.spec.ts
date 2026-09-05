import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('recovers an offline draft after closing its tab and preserves both sides of a revision conflict', async ({ page, context }) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (email === undefined || password === undefined) throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');

  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/');

  const created = await page.request.post('/api/v1/documents', { data: {
    title: `恢复与冲突检查 ${randomUUID()}`,
    content: { type: 'doc', content: [{
      type: 'paragraph', attrs: { blockId: randomUUID() },
      content: [{ type: 'text', text: '初始服务器内容' }],
    }] },
  } });
  expect(created.status()).toBe(201);
  const document = await created.json() as { id: string };
  const url = `/documents/${document.id}`;
  const endpoint = `/api/v1/documents/${document.id}`;
  await page.goto(url);
  await expect(page.getByRole('textbox', { name: 'Document editor', exact: true })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole('textbox', { name: '页面标题', exact: true }).fill('离线保留的标题');
  await expect(page.getByLabel('Save status', { exact: true })).toHaveText('离线');
  await page.close();
  await context.setOffline(false);

  const recovered = await context.newPage();
  await recovered.goto(url);
  await expect(recovered.getByRole('dialog', { name: '发现本地草稿', exact: true })).toBeVisible();
  await recovered.getByRole('button', { name: '恢复草稿', exact: true }).click();
  await expect(recovered.getByLabel('Save status', { exact: true })).toHaveText('已保存');
  await expect(recovered.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('离线保留的标题');
  expect((await (await recovered.request.get(endpoint)).json()).title).toBe('离线保留的标题');

  const second = await context.newPage();
  await second.goto(url);
  await expect(second.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('离线保留的标题');
  await recovered.getByRole('textbox', { name: '页面标题', exact: true }).fill('标签页一已确认版本');
  await expect(recovered.getByLabel('Save status', { exact: true })).toHaveText('已保存');

  await second.getByRole('textbox', { name: '页面标题', exact: true }).fill('标签页二保留的冲突版本');
  await expect(second.getByRole('dialog', { name: '保存冲突', exact: true })).toBeVisible();
  expect((await (await second.request.get(endpoint)).json()).title).toBe('标签页一已确认版本');
  const copied = second.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/api/v1/documents' && response.status() === 201);
  await second.getByRole('button', { name: '保留为副本', exact: true }).click();
  const copy = await (await copied).json() as { id: string; title: string };
  expect(copy.id).not.toBe(document.id);
  expect(copy.title).toContain('标签页二保留的冲突版本');
  expect((await (await second.request.get(endpoint)).json()).title).toBe('标签页一已确认版本');
  await recovered.close();
  await second.close();
});
