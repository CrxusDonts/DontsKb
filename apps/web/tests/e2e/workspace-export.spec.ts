import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { enterEditMode } from './support/edit-mode';

const attachmentBytes = Buffer.from('DontsKb portable attachment bytes\n', 'utf8');

type ExportManifest = {
  formatVersion: number;
  documents: Array<{
    id: string;
    title: string;
    parentId: string | null;
    path: string;
    warnings: Array<{ code: string; message: string }>;
  }>;
  assets: Array<{ id: string; originalFilename: string; path: string }>;
};

async function createPage(page: Page, title: string, parentId: string | null = null): Promise<string> {
  const created = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/documents' &&
      response.status() === 201,
  );
  if (parentId === null) {
    await page.getByRole('button', { name: '新建文章', exact: true }).click();
  } else {
    const parent = page.locator(`[data-page-id="${parentId}"]`);
    await parent.hover();
    await parent.getByRole('button', { name: /下新建子页面$/ }).click();
  }
  const response = await created;
  const document = (await response.json()) as { id: string; parentId: string | null };
  expect(document.parentId).toBe(parentId);
  await expect(page).toHaveURL(new RegExp(`/documents/${document.id}$`));
  const titleInput = page.getByRole('textbox', { name: '页面标题', exact: true });
  await expect(titleInput).toHaveValue('未命名页面');
  await titleInput.fill(title);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  return document.id;
}

async function openExportFromSettings(page: Page) {
  await expect(page).toHaveURL(/\/settings$/);
  await page
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('button', { name: '数据管理', exact: true })
    .click();
  const trigger = page.getByRole('button', { name: '选择要导出的页面', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '导出 Markdown 与附件', exact: true });
  await expect(dialog).toBeVisible();
  return { dialog, trigger };
}

function readZipEntry(archivePath: string, entryPath: string): Buffer {
  return execFileSync('/usr/bin/unzip', ['-p', archivePath, entryPath], {
    encoding: 'buffer',
    maxBuffer: 300 * 1024 * 1024,
  });
}

test('keeps Cmd+K and native focus inside selected export, including while pending', async ({ page }) => {
  test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'requires the local layout fixture');
  await page.goto('/tests/e2e/fixtures/editor-controls.html?deep-tree&export-dialog');
  const exportTrigger = page.getByRole('button', { name: '选择要导出的页面', exact: true });

  await page.getByRole('button', { name: '搜索页面', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '搜索知识库', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '搜索知识库', exact: true })).toBeHidden();

  await exportTrigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '导出 Markdown 与附件', exact: true });
  const selection = dialog.getByRole('checkbox', { name: '第 1 层页面的完整标题', exact: true });
  const search = dialog.getByRole('searchbox', { name: '搜索页面', exact: true });
  await selection.check();
  await search.focus();

  await page.keyboard.press('Meta+k');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: '搜索知识库', exact: true })).toBeHidden();
  await expect(selection).toBeChecked();
  await expect(search).toBeFocused();

  await dialog.getByRole('button', { name: '下载 ZIP', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '正在导出…', exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.exportState)).toBe('pending');
  await page.keyboard.press('Meta+k');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: '搜索知识库', exact: true })).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.exportState)).toBe('pending');

  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]')?.textContent)).toContain(
    '导出 Markdown 与附件',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(exportTrigger).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.exportState)).toBe('aborted');
});

test('downloads only the selected hierarchy with newest Markdown and exact attachment bytes', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const { accessToken } = await signInThroughUi(page, testInfo);
  const apiOrigin = new URL(page.url()).origin;
  const safeApi = createCredentialSafeApiClient(apiOrigin, accessToken);
  const runId = `${Date.now().toString(36)}-${testInfo.project.name}`;
  const targetTitle = `未选链接目标 ${runId}`;
  const parentTitle = `导出父页面 ${runId}`;
  const sourceTitle = `导出来源 ${runId}`;
  const finalSentence = `导出前尚未确认的最后一句 ${runId}`;
  const attachmentName = `portable-${runId}.txt`;

  const targetId = await createPage(page, targetTitle);
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await editor.click();
  await editor.pressSequentially(`目标页面正文 ${runId}`);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');

  const parentId = await createPage(page, parentTitle);
  const sourceId = await createPage(page, sourceTitle, parentId);
  await editor.click();
  await editor.pressSequentially(`引用页面：[[${targetTitle}`);
  const linkPicker = page.getByRole('listbox', { name: '链接到页面', exact: true });
  await expect(linkPicker.getByRole('option', { name: targetTitle, exact: true })).toBeVisible();
  await editor.press('Enter');
  await expect(editor.getByRole('link', { name: targetTitle, exact: true })).toHaveAttribute(
    'href',
    `/documents/${targetId}`,
  );

  await editor.press('Enter');
  await editor.pressSequentially('/attachment');
  await expect(page.getByRole('option', { name: /附件/ })).toBeVisible();
  const chooserPromise = page.waitForEvent('filechooser');
  await editor.press('Enter');
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: attachmentName, mimeType: 'text/plain', buffer: attachmentBytes });
  await expect(editor.getByRole('group', { name: `附件 ${attachmentName}` })).toBeVisible();
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');

  const treeResponse = await safeApi.get('/api/v1/documents/tree');
  expect(treeResponse.ok()).toBe(true);
  const activeTree = await treeResponse.json<{
    items: Array<{ id: string; parentId: string | null; title: string }>;
  }>();
  expect(activeTree.items.find(item => item.id === sourceId)).toMatchObject({
    parentId,
    title: sourceTitle,
  });

  let releaseFinalSave!: () => void;
  let finalSaveIntercepted!: () => void;
  const finalSaveGate = new Promise<void>(resolve => {
    releaseFinalSave = resolve;
  });
  const intercepted = new Promise<void>(resolve => {
    finalSaveIntercepted = resolve;
  });
  let gateNextSave = true;
  await page.route(`**/api/v1/documents/${sourceId}`, async route => {
    if (route.request().method() === 'PATCH' && gateNextSave) {
      gateNextSave = false;
      finalSaveIntercepted();
      await finalSaveGate;
    }
    await route.continue();
  });
  await editor.locator('p').last().click();
  await editor.press('End');
  await editor.pressSequentially(finalSentence);
  await intercepted;

  await page.evaluate(() => {
    const urls = new Set<string>();
    const createObjectURL = URL.createObjectURL.bind(URL);
    const revokeObjectURL = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => {
      const url = createObjectURL(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      urls.delete(url);
      revokeObjectURL(url);
    };
    Object.defineProperty(window, 'activeExportBlobUrls', { value: () => urls.size });
  });

  const settingsNavigation = page.waitForURL(/\/settings$/);
  await page.getByRole('button', { name: '设置与帮助', exact: true }).click();
  await page.getByRole('menuitem', { name: '设置', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${sourceId}$`));
  await expect(page.getByRole('button', { name: '选择要导出的页面', exact: true })).toHaveCount(0);
  releaseFinalSave();
  await settingsNavigation;

  const { dialog: exportDialog } = await openExportFromSettings(page);
  await expect(exportDialog.getByRole('searchbox', { name: '搜索页面', exact: true })).toBeFocused();
  await exportDialog.getByRole('checkbox', { name: parentTitle, exact: true }).click();
  await exportDialog.getByRole('checkbox', { name: '包含子页面', exact: true }).click();
  await expect(exportDialog.getByText('已选择 1 个页面，将导出 2 个页面', { exact: true })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await exportDialog.getByRole('button', { name: '下载 ZIP', exact: true }).click();
  await expect(exportDialog.getByRole('button', { name: '正在导出…', exact: true })).toBeDisabled();
  await expect(exportDialog).toBeFocused();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^dontskb-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const archivePath = await download.path();
  if (archivePath === null) throw new Error('Browser download did not expose a completed archive path.');

  const entries = execFileSync('/usr/bin/unzip', ['-Z1', archivePath], { encoding: 'utf8' }).trim().split('\n');
  expect(entries).toContain('README.md');
  expect(entries).toContain('manifest.json');
  const manifest = JSON.parse(readZipEntry(archivePath, 'manifest.json').toString('utf8')) as ExportManifest;
  expect(manifest.formatVersion).toBe(1);
  const source = manifest.documents.find(document => document.title === sourceTitle);
  const parent = manifest.documents.find(document => document.title === parentTitle);
  const asset = manifest.assets.find(entry => entry.originalFilename === attachmentName);
  expect(manifest.documents.map(document => document.id).sort()).toEqual([parentId, sourceId].sort());
  expect(source).toMatchObject({ id: sourceId, path: `documents/${sourceId}.md` });
  expect(source).toMatchObject({ parentId });
  expect(parent).toMatchObject({ id: parentId, parentId: null, path: `documents/${parentId}.md` });
  expect(manifest.documents.some(document => document.id === targetId)).toBe(false);
  expect(asset).toBeDefined();
  expect(entries).toEqual(expect.arrayContaining([source!.path, parent!.path, asset!.path]));
  expect(entries).not.toContain(`documents/${targetId}.md`);

  const sourceMarkdown = readZipEntry(archivePath, source!.path).toString('utf8');
  const documentHref = `${apiOrigin}/documents/${targetId}`;
  const assetHref = `../${asset!.path}`;
  expect(sourceMarkdown).toContain(finalSentence);
  expect(sourceMarkdown).toContain(`](${documentHref})`);
  expect(sourceMarkdown).toContain(`](${assetHref})`);
  expect(posix.normalize(posix.join(posix.dirname(source!.path), assetHref))).toBe(asset!.path);
  expect(source!.warnings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: 'LOSSY_FORMAT', message: expect.stringContaining('not included') }),
    ]),
  );
  expect(readZipEntry(archivePath, asset!.path)).toEqual(attachmentBytes);
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { activeExportBlobUrls: () => number }).activeExportBlobUrls()),
    )
    .toBe(0);

  await expect(exportDialog).toBeHidden();
  await page.getByRole('link', { name: '返回工作区', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  const parentRow = page.locator(`[data-page-id="${parentId}"]`);
  await expect(parentRow).toBeVisible();
  const sourceRow = page.locator(`[data-page-id="${sourceId}"]`);
  if (!(await sourceRow.isVisible())) {
    await parentRow.getByRole('button', { name: `展开页面：${parentTitle}`, exact: true }).click();
  }
  await sourceRow.getByRole('button', { name: sourceTitle, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${sourceId}$`));
  await enterEditMode(page);
  await editor.locator('p').last().click();
  await editor.press('End');
  await editor.pressSequentially(' export undo check');
  await expect(editor).toContainText('export undo check');
  await editor.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(editor).not.toContainText('export undo check');

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('button', { name: '展开页面列表', exact: true })).toBeVisible();
  const narrowAccountTrigger = page.getByRole('button', { name: '设置与帮助', exact: true });
  await expect(narrowAccountTrigger).toBeVisible();
  await narrowAccountTrigger.click();
  await page.getByRole('menuitem', { name: '设置', exact: true }).click();
  const { dialog: narrowDialog, trigger: narrowExportTrigger } = await openExportFromSettings(page);
  await expect(narrowDialog.getByRole('searchbox', { name: '搜索页面', exact: true })).toBeFocused();
  await expect(narrowDialog.getByText('已选择 0 个页面，将导出 0 个页面', { exact: true })).toBeVisible();
  await expect(narrowDialog.getByRole('button', { name: '下载 ZIP', exact: true })).toBeDisabled();
  await narrowDialog
    .getByRole('checkbox', {
      name: `${parentTitle} / ${sourceTitle}`,
      exact: true,
    })
    .click();
  await narrowDialog.getByRole('button', { name: '下载 ZIP', exact: true }).scrollIntoViewIfNeeded();
  await expect(narrowDialog.getByRole('button', { name: '下载 ZIP', exact: true })).toBeInViewport();
  const bounds = await narrowDialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('selected-export-375.png') });
  await page.keyboard.press('Escape');
  await expect(narrowDialog).toBeHidden();
  await expect(narrowExportTrigger).toBeFocused();
});
