import { expect, type Page, test } from '@playwright/test';

const conversationId = '06010000-0000-4000-8000-000000000001';
const documentId = '06010000-0000-4000-8000-000000000010';
const ownerId = '06010000-0000-4000-8000-000000000099';
const unexpectedApi: string[] = [];

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function installCommonRoutes(page: Page, baseURL: string, initialDefaultMode: 'default' | 'bypass' = 'default') {
  unexpectedApi.length = 0;
  let approvalSettings = {
    defaultMode: initialDefaultMode,
    revision: 0,
    updatedAt: null as string | null,
  };
  const approvalSettingsWrites: Array<Record<string, unknown>> = [];

  await page.addInitScript(
    ({ origin, ownerId }) => {
      if (location.origin !== origin) return;
      localStorage.setItem(
        `dontskb:backend:session:v1:${encodeURIComponent(origin)}`,
        JSON.stringify({
          protocol: 'opaque-bearer-v1',
          origin,
          token: 'scripted-agent-bypass-fixture',
          expiresAt: '2099-01-01T00:00:00Z',
          sessionId: 'scripted-session',
          user: { id: ownerId, username: 'fixture' },
        }),
      );
    },
    { origin: new URL(baseURL).origin, ownerId },
  );

  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path === '/api/v1/auth/me') return json({ id: ownerId, username: 'fixture' });
    if (path === '/api/v1/settings/preferences')
      return json({ theme: 'light', documentFont: 'sans', documentWidth: 'standard' });
    if (path === '/api/v1/document-tree')
      return json([{ id: documentId, title: 'Bypass 测试文档', parentId: null, position: 0 }]);
    if (path === '/api/v1/navigation') return json({ favorites: [], recent: [] });
    if (path === '/api/v1/workspace/activity')
      return json({
        from: '2026-11-01',
        to: '2026-11-30',
        editedPages: 0,
        newCaptures: 0,
        activeDays: 0,
        activeConversations: 0,
        modelRequests: 0,
        knownTokens: 0,
        unknownRequests: 0,
        topModel: null,
        days: [],
      });
    if (path === '/api/v1/captures') return json({ items: [], nextCursor: null });
    if (path === '/api/v1/captures/tags') return json({ items: [] });
    if (path === '/api/v1/captures/stats') return json({ total: 0, pinned: 0, archived: 0, trashed: 0 });
    if (path === '/api/v1/agent/memory-settings') return json({ enabled: false, revision: 1 });
    if (path === '/api/v1/agent/execution-settings')
      return json({
        revision: 1,
        requested: { activeMillis: 3600000, modelRequests: 128, toolCalls: 512, outputTokens: 1048576 },
        effective: { activeMillis: 3600000, modelRequests: 128, toolCalls: 512, outputTokens: 1048576 },
        deploymentBounds: { activeMillis: 3600000, modelRequests: 128, toolCalls: 512, outputTokens: 1048576 },
        limitedFields: [],
      });
    if (path === '/api/v1/agent/approval-settings') {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as Record<string, unknown>;
        approvalSettingsWrites.push(body);
        approvalSettings = {
          defaultMode: body.defaultMode === 'bypass' ? 'bypass' : 'default',
          revision: approvalSettings.revision + 1,
          updatedAt: new Date().toISOString(),
        };
      }
      return json(approvalSettings);
    }
    if (
      path === '/api/v1/agent/memories' ||
      path === '/api/v1/agent/connections' ||
      path === '/api/v1/agent/connection-options' ||
      path === '/api/v1/agent/skills'
    ) {
      return json([]);
    }
    unexpectedApi.push(`${request.method()} ${path}`);
    return route.abort();
  });

  return { approvalSettingsWrites };
}

test.afterEach(() => expect(unexpectedApi, 'All API calls must be scripted; no Java backend is used').toEqual([]));

test('switches conversation approval mode and sends expectedApprovalMode', async ({ page, baseURL }) => {
  await installCommonRoutes(page, baseURL!);
  const now = new Date().toISOString();
  let conversation = {
    id: conversationId,
    title: 'Bypass 模式验证',
    approvalMode: 'default' as 'default' | 'bypass',
    sequence: 0,
    attention: [],
    createdAt: now,
    updatedAt: now,
  };
  const approvalModeUpdates: Array<Record<string, unknown>> = [];
  const messageSubmissions: Array<Record<string, unknown>> = [];

  await page.route('**/api/v1/agent/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/execution-items')) return json({ items: [] });
    if (path.endsWith('/schedules')) return json([]);
    if (path.endsWith('/model-providers'))
      return json({
        revision: 1,
        items: [{ id: 'p', name: '测试服务商', apiStyle: 'responses', hasApiKey: true, revision: 1 }],
      });
    if (path.endsWith('/model-profiles'))
      return json({
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'fixture',
        items: [
          {
            id: 'fixture',
            name: '测试模型',
            revision: 1,
            configurationVersionId: '1',
            providerId: 'p',
            modelName: 'fixture',
            enabled: true,
            archived: false,
            reasoningSummary: false,
            options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
            supportedEfforts: [],
          },
        ],
        nextCursor: null,
      });
    if (/\/conversations\/[^/]+\/model$/.test(path)) {
      return json({
        revision: 1,
        selection: {
          source: 'personal',
          profileId: 'fixture',
          expectedRevision: 1,
          expectedModelVersion: '1',
          catalogRevision: 1,
        },
      });
    }
    if (path === '/api/v1/agent/conversations') return json([conversation]);
    if (path === `/api/v1/agent/conversations/${conversationId}/approval-mode` && request.method() === 'PUT') {
      const body = request.postDataJSON() as Record<string, unknown>;
      approvalModeUpdates.push(body);
      conversation = {
        ...conversation,
        approvalMode: body.approvalMode === 'bypass' ? 'bypass' : 'default',
        sequence: conversation.sequence + 1,
      };
      return json(conversation);
    }
    if (path === `/api/v1/agent/conversations/${conversationId}/snapshot`) {
      return json({
        conversation,
        messages: [],
        tasks: [],
        references: [],
        sequence: conversation.sequence,
      });
    }
    if (path.endsWith('/events')) {
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    }
    if (path === `/api/v1/agent/conversations/${conversationId}/messages` && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>;
      messageSubmissions.push(body);
      const task = {
        id: 'task-bypass-send',
        conversationId,
        goal: String(body.content ?? ''),
        goalRevision: 1,
        status: 'queued',
        modelId: 'fixture',
        plan: '',
        toolCalls: 0,
        modelRequests: 0,
        activeMillis: 0,
        authorization: 1,
        materials: [],
        proposals: [],
        deliveries: [],
        historyTurns: 0,
        historyOmitted: 0,
        createdAt: now,
        updatedAt: now,
      };
      return json({
        resolution: 'task_created',
        userMessage: {
          id: 'msg-u-bypass',
          conversationId,
          role: 'user',
          kind: 'user_input',
          content: String(body.content ?? ''),
          action: body.action ?? 'auto',
          linkedTaskId: task.id,
          references: [],
          createdAt: now,
        },
        assistantMessage: null,
        task,
        sequence: conversation.sequence + 1,
      });
    }
    return route.fallback();
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/agent?c=${conversationId}`);
  const control = page.locator('[data-approval-mode]').first();
  await expect(control).toHaveAttribute('data-approval-mode', 'default');
  await expect(control).toContainText('默认审批');

  await control.click();
  await page.getByRole('menuitem', { name: /Bypass 免审批/ }).click();

  await expect.poll(() => approvalModeUpdates).toEqual([{ approvalMode: 'bypass' }]);
  await expect(page.locator('[data-approval-mode="bypass"]').first()).toBeVisible();

  const textbox = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await textbox.fill('自动整理这篇文章');
  await page.getByRole('button', { name: '发送', exact: true }).click();

  await expect.poll(() => messageSubmissions.length).toBe(1);
  expect(messageSubmissions[0]?.expectedApprovalMode).toBe('bypass');
});

test('updates default approval mode in Agent settings', async ({ page, baseURL }) => {
  const { approvalSettingsWrites } = await installCommonRoutes(page, baseURL!, 'default');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/settings?section=agent');

  const group = page.getByRole('group', { name: '默认审批策略' });
  await expect(group).toBeVisible();
  const bypassRadio = group.getByRole('radio', { name: /Bypass 免审批/ });
  await expect(bypassRadio).toHaveAttribute('aria-checked', 'false');

  await bypassRadio.click();
  await expect.poll(() => approvalSettingsWrites.length).toBe(1);
  expect(approvalSettingsWrites[0]?.defaultMode).toBe('bypass');
  expect(approvalSettingsWrites[0]?.baseRevision).toBe(0);
  expect(typeof approvalSettingsWrites[0]?.operationId).toBe('string');

  await expect(group.getByRole('status')).toContainText('Bypass 免审批');
  await expect(bypassRadio).toHaveAttribute('aria-checked', 'true');
});

test('renders Cuelark Checkpoint for auto-applied edit and handles restore + 409 conflict', async ({
  page,
  baseURL,
}) => {
  await installCommonRoutes(page, baseURL!, 'bypass');
  const now = new Date().toISOString();
  const restoreRequests: Array<{ path: string; body: Record<string, unknown> }> = [];

  const makeProposal = (id: string, summary: string, docTitle: string) => ({
    id,
    taskId: 'task-checkpoint',
    goalRevision: 1,
    kind: 'document_edit',
    targetId: documentId,
    baseRevision: 2,
    summary,
    preview: '- 旧段落\n+ 新段落',
    digest: `digest-${id}`,
    status: 'applied',
    autoApproved: true,
    expiresAt: '2099-01-01T00:00:00Z',
    updatedAt: now,
    receipt: {
      action: 'document_edit',
      targetId: documentId,
      operationId: `op-${id}`,
      revision: 3,
      resultHash: 'hash',
      changedBlockIds: ['b1'],
    },
    _title: docTitle,
  });

  const firstProposal = makeProposal('prop-cp-1', '优化文章导语', '可恢复的文档');
  const secondProposal = makeProposal('prop-cp-2', '修订总结段落', '已发生后续修改的文档');

  await page.route(`**/api/v1/documents/${documentId}/versions/*/restore`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON() as Record<string, unknown>;
    restoreRequests.push({ path, body });
    if (restoreRequests.length === 1) {
      return route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: { id: documentId, revision: 4 },
        },
      });
    }
    return route.fulfill({
      status: 409,
      json: {
        code: 'revision_conflict',
        desc: '文档已更新，请重新读取后保存',
        data: null,
      },
    });
  });

  await page.route('**/api/v1/agent/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/execution-items')) return json({ items: [] });
    if (path.endsWith('/schedules')) return json([]);
    if (path.endsWith('/model-providers'))
      return json({
        revision: 1,
        items: [{ id: 'p', name: '测试服务商', apiStyle: 'responses', hasApiKey: true, revision: 1 }],
      });
    if (path.endsWith('/model-profiles'))
      return json({
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'fixture',
        items: [
          {
            id: 'fixture',
            name: '测试模型',
            revision: 1,
            configurationVersionId: '1',
            providerId: 'p',
            modelName: 'fixture',
            enabled: true,
            archived: false,
            reasoningSummary: false,
            options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
            supportedEfforts: [],
          },
        ],
        nextCursor: null,
      });
    if (/\/conversations\/[^/]+\/model$/.test(path)) {
      return json({
        revision: 1,
        selection: {
          source: 'personal',
          profileId: 'fixture',
          expectedRevision: 1,
          expectedModelVersion: '1',
          catalogRevision: 1,
        },
      });
    }
    if (path === '/api/v1/agent/conversations') {
      return json([
        {
          id: conversationId,
          title: 'Checkpoint 恢复验证',
          approvalMode: 'bypass',
          sequence: 1,
          attention: [],
          createdAt: now,
          updatedAt: now,
        },
      ]);
    }
    if (path === `/api/v1/agent/conversations/${conversationId}/snapshot`) {
      return json({
        conversation: {
          id: conversationId,
          title: 'Checkpoint 恢复验证',
          approvalMode: 'bypass',
          sequence: 1,
          attention: [],
          createdAt: now,
          updatedAt: now,
        },
        messages: [],
        tasks: [
          {
            id: 'task-checkpoint',
            conversationId,
            goal: '自动编辑文章',
            goalRevision: 1,
            status: 'completed',
            modelId: 'fixture',
            plan: '',
            answer: '已自动编辑完成。',
            toolCalls: 1,
            modelRequests: 1,
            activeMillis: 1200,
            authorization: 1,
            materials: [],
            proposals: [firstProposal, secondProposal],
            deliveries: [],
            historyTurns: 0,
            historyOmitted: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
        references: [],
        sequence: 1,
      });
    }
    if (path === '/api/v1/agent/proposals/prop-cp-1' || path === '/api/v1/agent/proposals/prop-cp-2') {
      const target = path.endsWith('prop-cp-1') ? firstProposal : secondProposal;
      return json({
        proposal: target,
        beforeTitle: target._title,
        afterTitle: target._title,
        beforeMarkdown: '旧正文内容',
        afterMarkdown: '新正文内容',
        warnings: [],
      });
    }
    if (path.endsWith('/events')) {
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    }
    return route.fallback();
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/agent?c=${conversationId}`);

  const group = page.locator('[data-slot="checkpoint-group"]');
  await expect(group).toHaveCount(1);
  const pill = group.locator('[data-slot="checkpoint-group-pill"]');
  await expect(pill).toContainText('已自动编辑《优化文章导语》· 2 处修订');
  await expect(pill.getByRole('button', { name: '查看变更' })).toBeVisible();
  const expand = pill.getByRole('button', { name: '展开明细' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(group.getByRole('region', { name: '自动编辑明细' })).toBeHidden();

  await expand.click();
  const details = group.getByRole('region', { name: '自动编辑明细' });
  await expect(details).toBeVisible();
  const checkpoints = details.locator('section[data-proposal-id]');
  await expect(checkpoints).toHaveCount(2);
  await expect(checkpoints.nth(0)).toContainText('《优化文章导语》');
  await expect(checkpoints.nth(0)).toContainText('查看变更');
  await expect(checkpoints.nth(0)).toContainText('恢复改前');
  await expect(checkpoints.nth(1)).toContainText('《修订总结段落》');

  await checkpoints.nth(0).getByRole('button', { name: '恢复改前' }).click();
  await expect.poll(() => restoreRequests.length).toBe(1);
  expect(restoreRequests[0]).toEqual({
    path: `/api/v1/documents/${documentId}/versions/2/restore`,
    body: { baseRevision: 3 },
  });
  await expect(checkpoints.nth(0).getByRole('button', { name: '已恢复改前' })).toBeDisabled();

  await checkpoints.nth(1).getByRole('button', { name: '恢复改前' }).click();
  await expect.poll(() => restoreRequests.length).toBe(2);
  await expect(checkpoints.nth(1).getByRole('alert')).toContainText('文章在自动编辑后已被修改');
});
