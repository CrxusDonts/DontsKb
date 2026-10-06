import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { enterEditMode } from './support/edit-mode';

function content(text: string) {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: randomUUID() },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

test('moves a parent subtree to trash and restores only that deletion batch', async ({ page }, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  const runId = `${Date.now().toString(36)}-${testInfo.project.name}`;
  const parentTitle = `回收父页面 ${runId}`;
  const childTitle = `回收子页面 ${runId}`;
  const oldChildTitle = `此前已删除 ${runId}`;
  const finalSentence = ` 删除前最后修改 ${runId}`;
  const parentResponse = await api.post('/api/v1/documents', {
    data: { title: parentTitle, content: content('parent') },
  });
  expect(parentResponse.status()).toBe(201);
  const parent = await parentResponse.json<{ id: string; revision: number }>();
  const childResponse = await api.post('/api/v1/documents', {
    data: { title: childTitle, parentId: parent.id, content: content('child') },
  });
  const child = await childResponse.json<{ id: string; revision: number }>();
  const oldChildResponse = await api.post('/api/v1/documents', {
    data: { title: oldChildTitle, parentId: parent.id, content: content('old child') },
  });
  const oldChild = await oldChildResponse.json<{ id: string; revision: number }>();
  expect(
    (await api.post(`/api/v1/documents/${oldChild.id}/trash`, { data: { baseRevision: oldChild.revision } })).status(),
  ).toBe(200);

  await page.goto(`/documents/${parent.id}`);
  // Opening an existing page lands in browse mode; editing needs the explicit switch.
  await enterEditMode(page);
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(parentTitle);
  let releaseFinalSave!: () => void;
  let finalSaveIntercepted!: () => void;
  const finalSaveGate = new Promise<void>(resolve => {
    releaseFinalSave = resolve;
  });
  const intercepted = new Promise<void>(resolve => {
    finalSaveIntercepted = resolve;
  });
  let gateNextSave = true;
  await page.route(`**/api/v1/documents/${parent.id}`, async route => {
    if (route.request().method() === 'PATCH' && gateNextSave) {
      gateNextSave = false;
      finalSaveIntercepted();
      await finalSaveGate;
    }
    await route.continue();
  });
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await editor.locator('p').last().click();
  await editor.press('End');
  await editor.pressSequentially(finalSentence);
  await intercepted;
  await page.getByRole('button', { name: '页面操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '移入回收站', exact: true }).click();
  let trashRequestStarted = false;
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === `/api/v1/documents/${parent.id}/trash`) {
      trashRequestStarted = true;
    }
  });
  const trashResponse = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api/v1/documents/${parent.id}/trash`,
  );
  await page.getByRole('button', { name: '确认移入回收站', exact: true }).click();
  const trashStartedBeforeSaveCompleted = trashRequestStarted;
  releaseFinalSave();
  expect(trashStartedBeforeSaveCompleted).toBe(false);
  expect((await trashResponse).status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: '设置与帮助', exact: true }).click();
  await page.getByRole('menuitem', { name: '回收站', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '回收站', exact: true });
  await expect(dialog.getByText(parentTitle, { exact: true })).toBeVisible();
  await expect(dialog.getByText(childTitle, { exact: true })).toBeVisible();
  await expect(dialog.getByText(oldChildTitle, { exact: true })).toBeVisible();
  const restoreResponse = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api/v1/documents/${parent.id}/restore`,
  );
  await dialog.getByRole('button', { name: `恢复${parentTitle}`, exact: true }).click();
  expect((await restoreResponse).status()).toBe(200);
  await expect(dialog.getByText(parentTitle, { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(childTitle, { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(oldChildTitle, { exact: true })).toBeVisible();
  const restoredParentResponse = await api.get(`/api/v1/documents/${parent.id}`);
  expect(restoredParentResponse.status()).toBe(200);
  const restoredParent = await restoredParentResponse.json<{ content: Record<string, unknown> }>();
  expect(JSON.stringify(restoredParent.content)).toContain(finalSentence.trim());
  expect((await api.get(`/api/v1/documents/${child.id}`)).status()).toBe(200);
  expect((await api.get(`/api/v1/documents/${oldChild.id}`)).status()).toBe(404);
});

test('previews and imports an ordinary Markdown ZIP with its relative page link and image', async ({
  page,
}, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  const runId = `${Date.now().toString(36)}-${testInfo.project.name}`;
  const parentTitle = `导入父页面 ${runId}`;
  const childTitle = `导入子页面 ${runId}`;
  const fixtureRoot = testInfo.outputPath('ordinary-import');
  const notes = join(fixtureRoot, 'notes');
  const imageBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, 'parent.md'), `# ${parentTitle}\n\n父页面正文。\n`);
  writeFileSync(
    join(notes, 'child.md'),
    `# ${childTitle}\n\n[打开父页面](./parent.md)\n\n![Imported pixel](./pixel.png)\n`,
  );
  writeFileSync(join(notes, 'pixel.png'), imageBytes);
  const archive = testInfo.outputPath(`ordinary-import-${runId}.zip`);
  execFileSync('/usr/bin/zip', ['-q', '-r', archive, 'notes'], { cwd: fixtureRoot });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: '设置与帮助', exact: true }).click();
  await page.getByRole('button', { name: '导入 Markdown', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '导入 Markdown', exact: true });
  const input = dialog.getByLabel('选择 Markdown 或 ZIP 文件', { exact: true });
  await expect(input).toBeFocused();
  await input.setInputFiles(archive);
  const previewResponse = page.waitForResponse(
    response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/imports/preview',
  );
  await dialog.getByRole('button', { name: '预览导入', exact: true }).click();
  expect((await previewResponse).status()).toBe(200);
  await expect(dialog.getByText(parentTitle, { exact: true })).toBeVisible();
  await expect(dialog.getByText(childTitle, { exact: true })).toBeVisible();
  await expect(dialog.getByText('1 个附件', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('import-preview-375.png') });

  let releaseImport!: () => void;
  let importIntercepted!: () => void;
  const importGate = new Promise<void>(resolve => {
    releaseImport = resolve;
  });
  const importStarted = new Promise<void>(resolve => {
    importIntercepted = resolve;
  });
  await page.route('**/api/v1/imports/workspace', async route => {
    if (route.request().method() === 'POST') {
      importIntercepted();
      await importGate;
    }
    await route.continue();
  });
  const importResponse = page.waitForResponse(
    response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/imports/workspace',
  );
  await dialog.getByRole('button', { name: '确认导入', exact: true }).click();
  await importStarted;
  const focusedBeforeTab = await dialog.evaluate(element => document.activeElement === element);
  await page.keyboard.press('Tab');
  const focusedAfterTab = await dialog.evaluate(element => document.activeElement === element);
  releaseImport();
  expect(focusedBeforeTab).toBe(true);
  expect(focusedAfterTab).toBe(true);
  const response = await importResponse;
  expect(response.status()).toBe(201);
  const result = (await response.json()) as { documents: Array<{ id: string; title: string; path: string }> };
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: `已导入 ${result.documents.length} 个页面` })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('import-success-375.png') });
  const parent = result.documents.find(document => document.title === parentTitle);
  const child = result.documents.find(document => document.title === childTitle);
  expect(parent).toBeDefined();
  expect(child).toBeDefined();
  expect((await api.get(`/api/v1/documents/${child!.id}`)).status()).toBe(200);

  await page.goto(`/documents/${child!.id}`);
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(editor.getByRole('link', { name: '打开父页面', exact: true })).toHaveAttribute(
    'href',
    `/documents/${parent!.id}`,
  );
  await expect(editor.getByRole('img', { name: 'Imported pixel', exact: true })).toBeVisible();
});
