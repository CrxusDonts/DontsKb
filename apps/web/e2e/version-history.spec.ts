import { expect, test, type Page } from '@playwright/test';

async function openHistory(page: Page) {
  const historyTab = page.getByRole('tab', { name: 'Show history' });
  if (!await historyTab.isVisible()) {
    await page.getByRole('button', { name: 'Expand page context' }).click();
  }
  await expect(historyTab).toBeVisible();
  await historyTab.click();
}

test('previews and safely restores an immutable document version', async ({ page }) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (email === undefined || password === undefined) {
    throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');
  }

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  const signedIn = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/api/auth/sign-in/email'
      && response.request().method() === 'POST'
      && response.status() === 200
  ));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await signedIn;

  await page.getByRole('button', { name: 'Create new page' }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  const title = page.getByRole('textbox', { name: '页面标题' });
  const editor = page.getByRole('textbox', { name: 'Document editor' });
  await title.fill('Version A');
  await editor.fill('Content A');
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);

  await openHistory(page);
  const checkpointResponse = page.waitForResponse((response) => (
    new URL(response.url()).pathname === `/api/v1/documents/${documentId}/versions`
      && response.request().method() === 'POST'
      && response.status() === 201
  ));
  await page.getByRole('button', { name: '创建检查点' }).click();
  const checkpoint = await (await checkpointResponse).json() as { id: string };
  await expect(page.getByRole('list', { name: '版本记录' })).toContainText('Version A');

  await title.fill('Version B');
  await editor.fill('Content B');
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);

  const versionA = page.getByRole('list', { name: '版本记录' })
    .getByRole('button')
    .filter({ hasText: 'Version A' })
    .first();
  await versionA.click();
  const preview = page.getByLabel('版本预览');
  await expect(preview).toContainText('Content A');
  await expect(preview.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');

  const restoredResponse = page.waitForResponse((response) => (
    new URL(response.url()).pathname === `/api/v1/documents/${documentId}/versions/${checkpoint.id}/restore`
      && response.request().method() === 'POST'
      && response.status() === 200
  ));
  await page.getByRole('button', { name: '恢复此版本' }).click();
  await expect(page.getByRole('dialog', { name: '恢复历史版本？' })).toBeVisible();
  await page.getByRole('button', { name: '确认恢复' }).click();
  await restoredResponse;
  await expect(title).toHaveValue('Version A');
  await expect(editor).toContainText('Content A');

  await page.reload();
  await expect(title).toHaveValue('Version A');
  await expect(editor).toContainText('Content A');
  await openHistory(page);
  await expect(page.getByRole('list', { name: '版本记录' })).toContainText('Version B');

  const beforeDocumentResponse = await page.request.get(`/api/v1/documents/${documentId}`);
  expect(beforeDocumentResponse.ok()).toBe(true);
  const beforeDocument = await beforeDocumentResponse.json() as { revision: number; title: string; content: unknown };
  const beforeVersionsResponse = await page.request.get(`/api/v1/documents/${documentId}/versions?limit=100`);
  expect(beforeVersionsResponse.ok()).toBe(true);
  const beforeVersions = await beforeVersionsResponse.json() as { items: Array<{ id: string }> };

  const staleRestore = await page.request.post(
    `/api/v1/documents/${documentId}/versions/${checkpoint.id}/restore`,
    { data: { baseRevision: beforeDocument.revision - 1 } },
  );
  expect(staleRestore.status()).toBe(409);

  const afterDocument = await (await page.request.get(`/api/v1/documents/${documentId}`)).json();
  const afterVersions = await (await page.request.get(`/api/v1/documents/${documentId}/versions?limit=100`)).json();
  expect(afterDocument).toEqual(beforeDocument);
  expect(afterVersions).toEqual(beforeVersions);
});
