import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect as playwrightExpect } from '@playwright/test';

const expect = playwrightExpect.configure({ timeout: 20_000 });
const native = text => ({
  schemaVersion: 4,
  editor: {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: randomUUID() }, content: [{ type: 'text', text }] }],
  },
});

/** Invoked only by the parent's isolated Java runtime; no route mocks, trace, HAR or credential screenshots. */
export async function runKnowledgeAcceptance({ page, context, call, token, origin, documentId, documentUrl, checks }) {
  assert.ok(context && page && typeof call === 'function');
  const ensureDetails = async () => {
    // goto() completes before React/query hydration. Wait for the actual control,
    // then inspect its current state rather than treating a not-yet-mounted panel as collapsed.
    const toggle = page.getByRole('button', { name: /^(展开页面详情|收起页面详情)$/ });
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute('aria-label')) === '展开页面详情') await toggle.click();
    const panel = page.getByRole('complementary', { name: '页面详情', exact: true });
    await expect(panel).toBeVisible();
    return panel;
  };
  const suffix = randomUUID().slice(0, 8);
  const initial = await call('GET', `/api/v1/documents/${documentId}`, undefined, token);
  const parentTitle = `组织父页-${suffix}`;
  const parent = await call(
    'POST',
    '/api/v1/documents',
    { operationId: randomUUID(), title: parentTitle, content: native('知识库组织验收父页面'), parentId: null },
    token,
    201,
  );

  await page.goto(documentUrl);
  await expect(page.getByRole('heading', { name: initial.title, exact: true })).toBeVisible();
  const pages = page.getByRole('navigation', { name: '页面列表', exact: true });
  if (!(await pages.isVisible())) await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
  const tree = page.getByRole('tree', { name: '工作区页面', exact: true });
  await tree.getByRole('button', { name: `页面操作：${initial.title}`, exact: true }).click();
  await page.getByRole('menuitem', { name: '移动页面', exact: true }).click();
  const moved = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === `/api/v1/document-tree/${documentId}/position` &&
      response.request().method() === 'PUT',
  );
  await page.getByRole('menuitem', { name: `移动到：${parentTitle}`, exact: true }).click();
  assert.equal((await moved).status(), 200);
  await expect
    .poll(
      async () =>
        (await call('GET', '/api/v1/document-tree', undefined, token)).find(item => item.id === documentId)?.parentId,
    )
    .toBe(parent.id);
  assert.equal(
    (await call('GET', `/api/v1/documents/${documentId}`, undefined, token)).revision,
    initial.revision,
    'UI organization must not create a content revision',
  );
  checks.push('existing page-tree menu moves a real document without changing content revision');

  const unfavorite = page.getByRole('button', { name: '取消收藏页面', exact: true });
  if (await unfavorite.isVisible()) await unfavorite.click();
  const favorite = page.getByRole('button', { name: '收藏页面', exact: true });
  await expect(favorite).toBeEnabled();
  await favorite.click();
  await expect(
    page
      .getByRole('region', { name: '收藏页面', exact: true })
      .getByRole('button', { name: initial.title, exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: '工作区首页', exact: true }).click();
  const recent = page
    .locator('section.workspace-home-section')
    .filter({ has: page.getByRole('heading', { name: '最近访问', exact: true }) });
  await expect(recent.getByRole('button').filter({ hasText: initial.title }).first()).toBeVisible();
  checks.push('favorite controls and workspace recent visits reflect persisted navigation');

  await page.goto(documentUrl);
  const details = await ensureDetails();
  await details.getByRole('tab', { name: '属性', exact: true }).click();
  const tagName = `知识验收-${suffix}`;
  const tagInput = details.getByRole('combobox', { name: '添加标签', exact: true });
  await tagInput.fill(tagName);
  await tagInput.press('Enter');
  await expect(details.getByRole('button', { name: `移除标签：${tagName}`, exact: true })).toBeEnabled();
  await expect
    .poll(async () =>
      (await call('GET', `/api/v1/documents/${documentId}/tags`, undefined, token)).map(tag => tag.name),
    )
    .toContain(tagName);
  await page.reload();
  await ensureDetails();
  await page.getByRole('tab', { name: '属性', exact: true }).click();
  await expect(page.getByRole('button', { name: `移除标签：${tagName}`, exact: true })).toBeVisible();
  checks.push('existing property editor creates and persists an owner-scoped document tag');

  await page.goto(origin + '/settings');
  await page
    .getByRole('group', { name: '正文宽度', exact: true })
    .getByRole('button', { name: '宽版', exact: true })
    .click();
  await page
    .getByRole('group', { name: '正文字体', exact: true })
    .getByRole('button', { name: '衬线', exact: true })
    .click();
  await expect
    .poll(async () => {
      const value = await call('GET', '/api/v1/settings/preferences', undefined, token);
      return value.documentWidth === 'wide' && value.documentFont === 'serif';
    })
    .toBe(true);
  await page.reload();
  await expect(
    page.getByRole('group', { name: '正文宽度', exact: true }).getByRole('button', { name: '宽版', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('group', { name: '正文字体', exact: true }).getByRole('button', { name: '衬线', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  checks.push('existing reading preferences save to the account and hydrate after reload');

  const referenceTitle = `关联来源-${suffix}`;
  const referenceContent = native(`KnowledgeRelationNeedle-${suffix} `);
  referenceContent.editor.content[0].content.push({
    type: 'internalLink',
    attrs: { targetDocumentId: documentId, targetBlockId: null, label: initial.title },
  });
  const reference = await call(
    'POST',
    '/api/v1/documents',
    { operationId: randomUUID(), title: referenceTitle, content: referenceContent, parentId: null },
    token,
    201,
  );
  await page.goto(origin + `/documents/${reference.id}`);
  await page.getByRole('button', { name: '搜索页面', exact: true }).first().click();
  const search = page.getByRole('dialog', { name: '搜索知识库', exact: true });
  await search.getByRole('combobox', { name: '搜索页面和卡片', exact: true }).fill(`KnowledgeRelationNeedle-${suffix}`);
  await search.getByRole('option').filter({ hasText: referenceTitle }).first().click();
  await expect(page.getByRole('heading', { name: referenceTitle, exact: true })).toBeVisible();
  // The saved native atom renders as a real internal link in the existing browse editor.
  await page.locator(`.tiptap a[data-internal-link][data-target-document-id="${documentId}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${documentId}(?:\\?|$)`));
  const relations = await ensureDetails();
  await relations.getByRole('tab', { name: '反向链接', exact: true }).click();
  await expect(relations.getByRole('button', { name: referenceTitle, exact: true })).toBeVisible();
  await relations.getByRole('button', { name: referenceTitle, exact: true }).click();
  await expect(page.getByRole('heading', { name: referenceTitle, exact: true })).toBeVisible();
  checks.push(
    'global search opens a real native document, internal navigation and backlink panels follow persisted projections',
  );

  await page.goto(documentUrl);
  const historyPanel = await ensureDetails();
  await historyPanel.getByRole('tab', { name: '历史', exact: true }).click();
  const checkpointResponse = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === `/api/v1/documents/${documentId}/versions` &&
      response.request().method() === 'POST',
  );
  await historyPanel.getByRole('button', { name: '创建检查点', exact: true }).click();
  const checkpointHttp = await checkpointResponse;
  assert.equal(checkpointHttp.status(), 201);
  const checkpoint = (await checkpointHttp.json()).data;
  const current = await call('GET', `/api/v1/documents/${documentId}`, undefined, token);
  const changed = await call(
    'PUT',
    `/api/v1/documents/${documentId}`,
    { baseRevision: current.revision, title: `待恢复标题-${suffix}`, content: current.content },
    token,
  );
  await page.reload();
  await ensureDetails();
  await page.getByRole('tab', { name: '历史', exact: true }).click();
  const version = page.locator('button.version-item').filter({
    has: page.locator('.version-revision').filter({ hasText: new RegExp(`^修订 ${checkpoint.revision}$`) }),
  });
  await version.click();
  await expect(page.getByRole('button', { name: '恢复此版本', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '恢复此版本', exact: true }).click();
  await page
    .getByRole('dialog', { name: '恢复历史版本？', exact: true })
    .getByRole('button', { name: '确认恢复', exact: true })
    .click();
  await expect
    .poll(async () => (await call('GET', `/api/v1/documents/${documentId}`, undefined, token)).title)
    .toBe(current.title);
  const restored = await call('GET', `/api/v1/documents/${documentId}`, undefined, token);
  assert.equal(restored.revision, changed.revision + 1);
  assert.deepEqual(restored.content, current.content);
  checks.push('history UI checkpoints saved native content and restores through a new CAS revision');

  await page.goto(documentUrl);
  await page.getByRole('button', { name: '页面操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '移入回收站', exact: true }).click();
  const trashResponse = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api/v1/documents/${documentId}/trash`,
  );
  await page
    .getByRole('dialog', { name: '将页面移入回收站', exact: true })
    .getByRole('button', { name: '确认移入回收站', exact: true })
    .click();
  assert.equal((await trashResponse).status(), 200);
  await call('GET', `/api/v1/documents/${documentId}`, undefined, token, 404);
  await page.goto(origin + '/');
  await page.getByRole('button', { name: '设置与帮助', exact: true }).first().click();
  await page.getByRole('menuitem', { name: '回收站', exact: true }).click();
  const trash = page.getByRole('dialog', { name: '回收站', exact: true });
  await trash.getByRole('button', { name: `恢复${restored.title}`, exact: true }).click();
  await expect
    .poll(async () => {
      const listing = await call('GET', '/api/v1/trash?page=1&pageSize=100', undefined, token);
      return listing.items.some(item => item.id === documentId);
    })
    .toBe(false);
  const returned = await call('GET', `/api/v1/documents/${documentId}`, undefined, token);
  assert.deepEqual(returned.content, restored.content);
  assert.ok(
    (await call('GET', `/api/v1/documents/${documentId}/tags`, undefined, token)).some(tag => tag.name === tagName),
  );
  assert.equal(
    (await call('GET', '/api/v1/document-tree', undefined, token)).find(item => item.id === documentId)?.parentId,
    null,
  );
  await page.goto(documentUrl);
  await expect(page.getByRole('heading', { name: restored.title, exact: true })).toBeVisible();
  checks.push('current-page trash and existing recycle-bin restore retain content/tags and return the page to root');
}
