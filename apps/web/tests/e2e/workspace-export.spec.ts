import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { signInThroughUi } from './support/auth';

const attachmentBytes = Buffer.from('DontsKb portable attachment bytes\n', 'utf8');

type ExportManifest = {
  formatVersion: number;
  documents: Array<{ id: string; title: string; path: string }>;
  assets: Array<{ id: string; originalFilename: string; path: string }>;
};

async function createPage(page: Page, title: string): Promise<string> {
  const created = page.waitForResponse((response) => (
    response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/v1/documents'
      && response.status() === 201
  ));
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  const response = await created;
  const document = await response.json() as { id: string };
  await expect(page).toHaveURL(new RegExp(`/documents/${document.id}$`));
  const titleInput = page.getByRole('textbox', { name: '页面标题', exact: true });
  await expect(titleInput).toHaveValue('未命名页面');
  await titleInput.fill(title);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  return document.id;
}

function readZipEntry(archivePath: string, entryPath: string): Buffer {
  return execFileSync('/usr/bin/unzip', ['-p', archivePath, entryPath], {
    encoding: 'buffer',
    maxBuffer: 300 * 1024 * 1024,
  });
}

test('downloads the newest Markdown, linked document and exact attachment bytes from the real workspace', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await signInThroughUi(page, testInfo);
  const runId = `${Date.now().toString(36)}-${testInfo.project.name}`;
  const targetTitle = `导出链接目标 ${runId}`;
  const sourceTitle = `导出来源 ${runId}`;
  const finalSentence = `导出前尚未确认的最后一句 ${runId}`;
  const attachmentName = `portable-${runId}.txt`;

  const targetId = await createPage(page, targetTitle);
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await editor.click();
  await editor.pressSequentially(`目标页面正文 ${runId}`);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');

  const sourceId = await createPage(page, sourceTitle);
  await editor.click();
  await editor.pressSequentially(`引用页面：[[${targetTitle}`);
  const linkPicker = page.getByRole('listbox', { name: '链接到页面', exact: true });
  await expect(linkPicker.getByRole('option', { name: targetTitle, exact: true })).toBeVisible();
  await editor.press('Enter');
  await expect(editor.getByRole('link', { name: targetTitle, exact: true }))
    .toHaveAttribute('href', `/documents/${targetId}`);

  await editor.press('Enter');
  await editor.pressSequentially('/attachment');
  await expect(page.getByRole('option', { name: /附件/ })).toBeVisible();
  const chooserPromise = page.waitForEvent('filechooser');
  await editor.press('Enter');
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: attachmentName, mimeType: 'text/plain', buffer: attachmentBytes });
  await expect(editor.getByRole('group', { name: `附件 ${attachmentName}` })).toBeVisible();
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');

  let releaseFinalSave!: () => void;
  let finalSaveIntercepted!: () => void;
  const finalSaveGate = new Promise<void>((resolve) => { releaseFinalSave = resolve; });
  const intercepted = new Promise<void>((resolve) => { finalSaveIntercepted = resolve; });
  let gateNextSave = true;
  await page.route(`**/api/v1/documents/${sourceId}`, async (route) => {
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
    URL.createObjectURL = (blob) => {
      const url = createObjectURL(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revokeObjectURL(url);
    };
    Object.defineProperty(window, 'activeExportBlobUrls', { value: () => urls.size });
  });

  await page.getByRole('button', { name: '账号菜单', exact: true }).click();
  const exportButton = page.getByRole('button', { name: '导出 Markdown 与附件', exact: true });
  await expect(exportButton).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('account-export-menu-desktop.png') });
  const downloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const busyButton = page.getByRole('button', { name: '正在导出…', exact: true });
  await expect(busyButton).toHaveAttribute('aria-disabled', 'true');
  await expect(busyButton).toBeFocused();
  await expect(page.getByRole('dialog', { name: '账号', exact: true })).toBeVisible();
  releaseFinalSave();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^dontskb-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const archivePath = await download.path();
  if (archivePath === null) throw new Error('Browser download did not expose a completed archive path.');

  const entries = execFileSync('/usr/bin/unzip', ['-Z1', archivePath], { encoding: 'utf8' })
    .trim().split('\n');
  expect(entries).toContain('README.md');
  expect(entries).toContain('manifest.json');
  const manifest = JSON.parse(readZipEntry(archivePath, 'manifest.json').toString('utf8')) as ExportManifest;
  expect(manifest.formatVersion).toBe(1);
  const source = manifest.documents.find((document) => document.title === sourceTitle);
  const target = manifest.documents.find((document) => document.title === targetTitle);
  const asset = manifest.assets.find((entry) => entry.originalFilename === attachmentName);
  expect(source).toMatchObject({ id: sourceId, path: `documents/${sourceId}.md` });
  expect(target).toMatchObject({ id: targetId, path: `documents/${targetId}.md` });
  expect(asset).toBeDefined();
  expect(entries).toEqual(expect.arrayContaining([source!.path, target!.path, asset!.path]));

  const sourceMarkdown = readZipEntry(archivePath, source!.path).toString('utf8');
  const documentHref = `./${targetId}.md`;
  const assetHref = `../${asset!.path}`;
  expect(sourceMarkdown).toContain(finalSentence);
  expect(sourceMarkdown).toContain(`](${documentHref})`);
  expect(sourceMarkdown).toContain(`](${assetHref})`);
  expect(posix.normalize(posix.join(posix.dirname(source!.path), documentHref))).toBe(target!.path);
  expect(posix.normalize(posix.join(posix.dirname(source!.path), assetHref))).toBe(asset!.path);
  expect(readZipEntry(archivePath, asset!.path)).toEqual(attachmentBytes);
  await expect.poll(() => page.evaluate(() => (
    window as unknown as { activeExportBlobUrls: () => number }
  ).activeExportBlobUrls())).toBe(0);

  await editor.locator('p').last().click();
  await editor.press('End');
  await editor.pressSequentially(' export undo check');
  await expect(editor).toContainText('export undo check');
  await editor.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(editor).not.toContainText('export undo check');

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: '账号菜单', exact: true }).click();
  const popover = page.getByRole('dialog', { name: '账号', exact: true });
  await expect(popover).toBeVisible();
  await expect(popover.getByRole('button', { name: '导出 Markdown 与附件', exact: true })).toBeVisible();
  const bounds = await popover.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('account-export-menu-375.png') });
});
