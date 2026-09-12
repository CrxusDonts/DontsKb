import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page, type Response as PlaywrightResponse } from '@playwright/test';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient, type CredentialSafeApiClient } from './support/credential-safe-api-client';
import { expectBearerWithoutCookie } from './support/credential-safe-assertions';
import { enterEditMode } from './support/edit-mode';

const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const attachmentBytes = Buffer.from('DontsKb historical attachment\n', 'utf8');

type UploadedAsset = { id: string; filename: string; mimeType: string; size: number };

async function openHistory(page: Page) {
  const historyTab = page.getByRole('tab', { name: '历史' });
  if (!(await historyTab.isVisible())) {
    await page.getByRole('button', { name: '展开页面详情' }).click();
  }
  await expect(historyTab).toBeVisible();
  await historyTab.click();
}

async function uploadAsset(api: CredentialSafeApiClient, file: { name: string; mimeType: string; buffer: Buffer }) {
  const response = await api.post('/api/v1/assets', {
    multipart: { file },
  });
  expect(response.status()).toBe(201);
  return response.json() as Promise<UploadedAsset>;
}

function assetContentResponse(page: Page, assetId: string) {
  return page.waitForResponse(
    response =>
      new URL(response.url()).pathname === `/api/v1/assets/${assetId}/content` &&
      response.request().method() === 'GET' &&
      response.status() === 200,
    { timeout: 10_000 },
  );
}

async function expectProtectedBytes(response: PlaywrightResponse, bytes: Buffer) {
  expectBearerWithoutCookie(response.request().headers());
  expect(await response.body()).toEqual(bytes);
}

async function downloadProtectedAttachment(page: Page, button: Locator, assetId: string) {
  const [response, download] = await Promise.all([
    assetContentResponse(page, assetId),
    page.waitForEvent('download', { timeout: 10_000 }),
    button.click({ timeout: 10_000 }),
  ]);
  await expectProtectedBytes(response, attachmentBytes);
  expect(download.suggestedFilename()).toBe('historical.txt');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks)).toEqual(attachmentBytes);
}

test('previews and safely restores an immutable document version', async ({ page }, testInfo) => {
  const runId = Date.now().toString(36);
  const versionATitle = `Version A ${runId}`;
  const versionBTitle = `Version B ${runId}`;
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);

  await page.getByRole('button', { name: '新建页面' }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  const title = page.getByRole('textbox', { name: '页面标题' });
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await title.fill(versionATitle);
  await editor.fill('Content A');
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);

  const [imageAsset, attachmentAsset] = await Promise.all([
    uploadAsset(api, { name: 'historical.png', mimeType: 'image/png', buffer: pngBytes }),
    uploadAsset(api, { name: 'historical.txt', mimeType: 'text/plain', buffer: attachmentBytes }),
  ]);
  const currentResponse = await api.get(`/api/v1/documents/${documentId}`);
  expect(currentResponse.ok()).toBe(true);
  const current = (await currentResponse.json()) as { revision: number };
  const versionAContent = {
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { blockId: randomUUID() }, content: [{ type: 'text', text: 'Content A' }] },
      {
        type: 'assetImage',
        attrs: {
          blockId: randomUUID(),
          assetId: imageAsset.id,
          filename: imageAsset.filename,
          mimeType: imageAsset.mimeType,
          size: imageAsset.size,
          alt: '历史一像素图',
        },
      },
      {
        type: 'attachment',
        attrs: {
          blockId: randomUUID(),
          assetId: attachmentAsset.id,
          filename: attachmentAsset.filename,
          mimeType: attachmentAsset.mimeType,
          size: attachmentAsset.size,
          alt: null,
        },
      },
    ],
  };
  const versionAUpdate = await api.patch(`/api/v1/documents/${documentId}`, {
    data: { baseRevision: current.revision, content: versionAContent, contentSchemaVersion: 2 },
  });
  expect(versionAUpdate.ok()).toBe(true);
  const initialImageResponse = assetContentResponse(page, imageAsset.id);
  await page.reload();
  await expectProtectedBytes(await initialImageResponse, pngBytes);
  await expect(editor.getByRole('img', { name: '历史一像素图', exact: true })).toBeVisible();
  await expect(editor.getByRole('group', { name: '附件 historical.txt', exact: true })).toBeVisible();

  await openHistory(page);
  const checkpointResponse = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === `/api/v1/documents/${documentId}/versions` &&
      response.request().method() === 'POST' &&
      response.status() === 201,
  );
  await page.getByRole('button', { name: '创建检查点' }).click();
  const checkpoint = (await (await checkpointResponse).json()) as { id: string };
  await expect(page.getByRole('list', { name: '版本记录' })).toContainText(versionATitle);

  await enterEditMode(page);
  await title.fill(versionBTitle);
  await editor.fill('Content B');
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);

  const versionA = page
    .getByRole('list', { name: '版本记录' })
    .getByRole('button')
    .filter({ hasText: versionATitle })
    .first();
  const previewImageResponse = assetContentResponse(page, imageAsset.id);
  await versionA.click();
  const preview = page.getByLabel('版本预览');
  await expectProtectedBytes(await previewImageResponse, pngBytes);
  await expect(preview).toContainText('Content A');
  await expect(preview.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');
  await expect(preview.getByRole('img', { name: '历史一像素图', exact: true })).toBeVisible();
  await downloadProtectedAttachment(
    page,
    preview.getByRole('button', { name: '下载 historical.txt', exact: true }),
    attachmentAsset.id,
  );

  const restoredResponse = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === `/api/v1/documents/${documentId}/versions/${checkpoint.id}/restore` &&
      response.request().method() === 'POST' &&
      response.status() === 200,
  );
  await page.getByRole('button', { name: '恢复此版本' }).click();
  await expect(page.getByRole('dialog', { name: '恢复历史版本？' })).toBeVisible();
  const restoredImageResponse = assetContentResponse(page, imageAsset.id);
  await page.getByRole('button', { name: '确认恢复' }).click();
  await Promise.all([
    restoredResponse,
    restoredImageResponse.then(response => expectProtectedBytes(response, pngBytes)),
  ]);
  await expect(title).toHaveValue(versionATitle);
  await expect(editor).toContainText('Content A');
  await expect(editor.getByRole('img', { name: '历史一像素图', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '关闭页面详情面板', exact: true }).click();
  await expect(page.getByRole('button', { name: '展开页面详情', exact: true })).toBeVisible();
  await downloadProtectedAttachment(
    page,
    editor.getByRole('button', { name: '下载 historical.txt', exact: true }),
    attachmentAsset.id,
  );

  const reloadedImageResponse = assetContentResponse(page, imageAsset.id);
  await page.reload();
  await expectProtectedBytes(await reloadedImageResponse, pngBytes);
  await enterEditMode(page);
  await expect(title).toHaveValue(versionATitle);
  await expect(editor).toContainText('Content A');
  await expect(editor.getByRole('img', { name: '历史一像素图', exact: true })).toBeVisible();
  await expect(editor.getByRole('group', { name: '附件 historical.txt', exact: true })).toBeVisible();
  await openHistory(page);
  await expect(page.getByRole('list', { name: '版本记录' })).toContainText(versionBTitle);

  const beforeDocumentResponse = await api.get(`/api/v1/documents/${documentId}`);
  expect(beforeDocumentResponse.ok()).toBe(true);
  const beforeDocument = (await beforeDocumentResponse.json()) as { revision: number; title: string; content: unknown };
  const beforeVersionsResponse = await api.get(`/api/v1/documents/${documentId}/versions?limit=100`);
  expect(beforeVersionsResponse.ok()).toBe(true);
  const beforeVersions = (await beforeVersionsResponse.json()) as { items: Array<{ id: string }> };

  const staleRestore = await api.post(`/api/v1/documents/${documentId}/versions/${checkpoint.id}/restore`, {
    data: { baseRevision: beforeDocument.revision - 1 },
  });
  expect(staleRestore.status()).toBe(409);

  const afterDocument = await (await api.get(`/api/v1/documents/${documentId}`)).json();
  const afterVersions = await (await api.get(`/api/v1/documents/${documentId}/versions?limit=100`)).json();
  expect(afterDocument).toEqual(beforeDocument);
  expect(afterVersions).toEqual(beforeVersions);
});
