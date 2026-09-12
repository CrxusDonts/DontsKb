import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import { expect, test } from '@playwright/test';

import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { enterEditMode } from './support/edit-mode';

test('persists favorites and recent visits, narrows search and compares a version before restoring', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const { accessToken } = await signInThroughUi(page, testInfo);
  page.setDefaultTimeout(10_000);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  const run = `${Date.now().toString(36)}-${testInfo.project.name}`;
  const term = `星海归档${run}`;
  const blockId = randomUUID();
  const content = (text: string) => ({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId }, content: [{ type: 'text', text }] }],
  });
  async function create(title: string, parentId: string | null) {
    const response = await api.post('/api/v1/documents', {
      data: {
        title,
        parentId,
        content: content(term),
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      },
    });
    expect(response.status()).toBe(201);
    return response.json<{ id: string; revision: number }>();
  }
  const parent = await create(`归档目录 ${run}`, null);
  const child = await create(`收藏页面 ${run}`, parent.id);
  const other = await create(`其他页面 ${run}`, null);
  await page.goto(`/documents/${child.id}`);
  await enterEditMode(page);
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(`收藏页面 ${run}`);

  await page.getByRole('button', { name: '收藏页面', exact: true }).click();
  const favorites = page.getByRole('region', { name: '收藏页面', exact: true });
  await expect(favorites.getByRole('button', { name: `收藏页面 ${run}`, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: '取消收藏页面', exact: true })).toBeVisible();
  await enterEditMode(page);

  const details = page.getByRole('button', { name: '展开页面详情', exact: true });
  if (await details.isVisible()) await details.click();
  await page.getByRole('tab', { name: '属性', exact: true }).click();
  const addTag = page.getByRole('combobox', { name: '添加标签', exact: true });
  await addTag.fill(`分类${run}`);
  const tagsSaved = page.waitForResponse(
    response =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname === `/api/v1/documents/${child.id}/tags` &&
      response.status() === 200,
  );
  await addTag.press('Enter');
  await tagsSaved;

  await page.goto(`/documents/${other.id}`);
  await enterEditMode(page);
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(`其他页面 ${run}`);
  await page.keyboard.press('ControlOrMeta+k');
  const search = page.getByRole('dialog', { name: '搜索知识库', exact: true });
  const input = search.getByRole('combobox', { name: '搜索页面和卡片', exact: true });
  const recent = search.getByRole('listbox', { name: '最近访问', exact: true });
  await expect(recent.getByRole('option').filter({ hasText: `收藏页面 ${run}` })).toBeVisible();
  await input.fill(term);
  const results = search.getByRole('listbox', { name: '搜索结果', exact: true });
  for (const title of [`归档目录 ${run}`, `收藏页面 ${run}`, `其他页面 ${run}`]) {
    await expect(results.getByRole('option').filter({ hasText: title })).toBeVisible();
  }
  await search.getByRole('button', { name: '筛选', exact: true }).click();
  await search.getByLabel('筛选页面子树', { exact: true }).click();
  await page.getByRole('option', { name: `归档目录 ${run}（含子页面）`, exact: true }).click();
  await expect(results.getByRole('option')).toHaveCount(2);
  await search.getByLabel('筛选标签', { exact: true }).click();
  await page.getByRole('option', { name: `分类${run}`, exact: true }).click();
  await search.getByLabel('筛选更新时间', { exact: true }).click();
  await page.getByRole('option', { name: '最近 7 天', exact: true }).click();
  await expect(results.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(search).toBeHidden();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(search.getByLabel('筛选页面子树', { exact: true })).toHaveValue(parent.id);
  await expect(search.getByLabel('筛选标签', { exact: true })).toHaveValue(`分类${run}`);
  await expect(search.getByLabel('筛选更新时间', { exact: true })).toHaveValue('7');
  await input.fill(term);
  await expect(results.getByRole('option')).toHaveCount(1);
  await results.getByRole('option').click();
  await expect(page).toHaveURL(
    url => url.pathname === `/documents/${child.id}` && url.searchParams.get('block') === blockId,
  );
  await expect(
    page.getByRole('textbox', { name: '正文编辑器', exact: true }).locator(`[data-blockid="${blockId}"]`),
  ).toBeInViewport();

  if (await details.isVisible()) await details.click();
  await page.getByRole('tab', { name: '历史', exact: true }).click();
  const checkpointResponse = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api/v1/documents/${child.id}/versions` &&
      response.status() === 201,
  );
  await page.getByRole('button', { name: '创建检查点', exact: true }).click();
  const checkpoint = (await (await checkpointResponse).json()) as { id: string };
  const title = page.getByRole('textbox', { name: '页面标题', exact: true });
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await enterEditMode(page);
  await title.fill(`修改后 ${run}`);
  await editor.fill('需要对比的新版正文');
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  await page
    .getByRole('list', { name: '版本记录', exact: true })
    .getByRole('button')
    .filter({ hasText: `收藏页面 ${run}` })
    .first()
    .click();
  const comparison = page.getByRole('region', { name: '恢复变更对比', exact: true });
  await expect(comparison).toContainText('标题变更');
  await expect(comparison).toContainText('需要对比的新版正文');
  await expect(comparison).toContainText(term);
  const restore = page.getByRole('button', { name: '恢复此版本', exact: true });
  await restore.click();
  const confirmation = page.getByRole('dialog', { name: '恢复历史版本？', exact: true });
  await expect(confirmation.getByRole('button', { name: '确认恢复', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(restore).toBeFocused();
  await expect(title).toHaveValue(`修改后 ${run}`);
  await restore.click();
  const restored = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api/v1/documents/${child.id}/versions/${checkpoint.id}/restore` &&
      response.status() === 200,
  );
  await confirmation.getByRole('button', { name: '确认恢复', exact: true }).click();
  await restored;
  await expect(title).toHaveValue(`收藏页面 ${run}`);
  await expect(editor).toContainText(term);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.keyboard.press('ControlOrMeta+k');
  await expect(search).toBeVisible();
  const filterToggle = search.getByRole('button', { name: /筛选/, exact: true });
  if ((await filterToggle.getAttribute('aria-expanded')) !== 'true') await filterToggle.click();
  for (const label of ['筛选标签', '筛选页面子树', '筛选更新时间']) {
    await expect(search.getByLabel(label, { exact: true })).toBeInViewport();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('search-filters-375.png') });
  await page.keyboard.press('Escape');
});
