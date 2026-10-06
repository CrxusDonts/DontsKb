import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { enterEditMode } from './support/edit-mode';

test('recovers an offline draft after closing its tab and preserves both sides of a revision conflict', async ({
  page,
  context,
}, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);

  const created = await api.post('/api/v1/documents', {
    data: {
      title: `恢复与冲突检查 ${randomUUID()}`,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: randomUUID() },
            content: [{ type: 'text', text: '初始服务器内容' }],
          },
        ],
      },
    },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };
  const url = `/documents/${document.id}`;
  const endpoint = `/api/v1/documents/${document.id}`;
  await page.goto(url);
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
  // Opening an existing page lands in browse mode; editing needs the explicit switch.
  await enterEditMode(page);

  await context.setOffline(true);
  await page.getByRole('textbox', { name: '页面标题', exact: true }).fill('离线保留的标题');
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('尚未同步');
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveAttribute('title', /修改已保存在本机/);
  await page.close();
  await context.setOffline(false);

  const recovered = await context.newPage();
  await recovered.goto(url);
  await expect(recovered.getByRole('dialog', { name: '发现本地草稿', exact: true })).toBeVisible();
  await recovered.getByRole('button', { name: '继续编辑本机草稿', exact: true }).click();
  // Restoring keeps the reopened page in browse mode; confirm the switch before editing again.
  await enterEditMode(recovered);
  await expect(recovered.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  await expect(recovered.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('离线保留的标题');
  expect((await (await api.get(endpoint)).json<{ title: string }>()).title).toBe('离线保留的标题');

  const second = await context.newPage();
  await second.goto(url);
  // Opening an existing page lands in browse mode; the conflict edit needs the explicit switch.
  await enterEditMode(second);
  await expect(second.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('离线保留的标题');
  await recovered.getByRole('textbox', { name: '页面标题', exact: true }).fill('标签页一已确认版本');
  await expect(recovered.getByLabel('保存状态', { exact: true })).toHaveText('已保存');

  await second.getByRole('textbox', { name: '页面标题', exact: true }).fill('标签页二保留的冲突版本');
  await expect(second.getByRole('dialog', { name: '保存冲突', exact: true })).toBeVisible();
  expect((await (await api.get(endpoint)).json<{ title: string }>()).title).toBe('标签页一已确认版本');
  const copied = second.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/documents' &&
      response.status() === 201,
  );
  await second.getByRole('button', { name: '将本机修改另存为新页面', exact: true }).click();
  const copy = (await (await copied).json()) as { id: string; title: string };
  expect(copy.id).not.toBe(document.id);
  expect(copy.title).toContain('标签页二保留的冲突版本');
  expect((await (await api.get(endpoint)).json<{ title: string }>()).title).toBe('标签页一已确认版本');
  await recovered.close();
  await second.close();
});
