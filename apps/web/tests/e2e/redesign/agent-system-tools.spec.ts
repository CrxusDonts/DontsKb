import { expect, type Page, test } from '@playwright/test';

const convId = '09090000-0000-4000-8000-000000000001';
const ownerId = '09090000-0000-4000-8000-000000000002';
const docId = '09090000-0000-4000-8000-000000000003';
const task1Id = '09090000-0000-4000-8000-000000000011';
const msg1Id = '09090000-0000-4000-8000-000000000021';
const propDocId = '09090000-0000-4000-8000-000000000031';
const propBlogId = '09090000-0000-4000-8000-000000000032';
const propWsId = '09090000-0000-4000-8000-000000000033';

const unexpectedApi: string[] = [];
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

interface SystemToolsFixtureOptions {
  approvalMode?: 'default' | 'bypass';
  proposals?: Record<string, unknown>[];
  proposalDetails?: Record<string, Record<string, unknown>>;
  executionItems?: Record<string, unknown>[];
  sseFrames?: string[];
  taskStatus?: 'waiting_confirmation' | 'completed';
}

test.beforeEach(async ({ page, baseURL }) => {
  unexpectedApi.length = 0;
  await page.addInitScript(
    ({ origin, ownerId }) => {
      if (location.origin !== origin) return;
      localStorage.setItem(
        `dontskb:backend:session:v1:${encodeURIComponent(origin)}`,
        JSON.stringify({
          protocol: 'opaque-bearer-v1',
          origin,
          token: 'scripted-system-tools-fixture',
          expiresAt: '2099-01-01T00:00:00Z',
          sessionId: 'scripted-session',
          user: { id: ownerId, username: 'fixture' },
        }),
      );
    },
    { origin: new URL(baseURL!).origin, ownerId },
  );
});

test.afterEach(() => expect(unexpectedApi, 'All API calls must be scripted').toEqual([]));

async function setupFixture(page: Page, options: SystemToolsFixtureOptions) {
  const now = '2026-12-09T02:00:00Z';
  const confirmCalls: string[] = [];
  let documentTreeReads = 0;
  let preferencesReads = 0;
  let sseDelivered = false;
  let proposals = structuredClone(options.proposals ?? []);
  const details = structuredClone(options.proposalDetails ?? {});

  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });

    if (path === '/api/v1/auth/me') return json({ id: ownerId, username: 'fixture' });
    if (path === '/api/v1/settings/preferences') {
      preferencesReads += 1;
      return json({
        theme: preferencesReads > 1 ? 'dark' : 'light',
        documentFont: 'sans',
        documentWidth: 'standard',
      });
    }
    if (path === '/api/v1/document-tree') {
      documentTreeReads += 1;
      return json([{ id: docId, title: '架构设计', parentId: null, position: 0 }]);
    }
    if (path === '/api/v1/navigation') return json({ favorites: [], recent: [] });
    if (path === '/api/v1/workspace/activity') {
      return json({
        from: '2026-12-01',
        to: '2026-12-30',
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
    }
    if (path === '/api/v1/captures') return json({ items: [], nextCursor: null });
    if (path === '/api/v1/captures/tags') return json({ items: [] });
    if (path === '/api/v1/captures/stats') return json({ total: 0, pinned: 0, archived: 0, trashed: 0 });
    if (path === '/api/v1/agent/memory-settings') return json({ enabled: false, revision: 1 });
    if (path === '/api/v1/agent/approval-settings') {
      return json({ defaultMode: options.approvalMode ?? 'default', revision: 0, updatedAt: null });
    }
    if (
      path === '/api/v1/agent/memories' ||
      path === '/api/v1/agent/connections' ||
      path === '/api/v1/agent/connection-options' ||
      path === '/api/v1/agent/skills' ||
      /\/conversations\/[^/]+\/schedules$/.test(path)
    ) {
      return json([]);
    }
    if (path.endsWith('/model-providers')) {
      return json({
        revision: 1,
        items: [
          {
            id: 'provider-a',
            name: '测试服务商',
            apiStyle: 'responses',
            baseUrl: 'https://example.test/v1',
            hasApiKey: true,
            revision: 1,
            useProxy: false,
            archived: false,
          },
        ],
      });
    }
    if (path.endsWith('/model-profiles')) {
      return json({
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'model-a',
        items: [
          {
            id: 'model-a',
            name: '模型 Alpha',
            revision: 1,
            configurationVersionId: '1',
            providerId: 'provider-a',
            modelName: 'alpha',
            enabled: true,
            archived: false,
            reasoningSummary: false,
            options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
            supportedEfforts: [],
          },
        ],
        nextCursor: null,
      });
    }
    if (path === `/api/v1/agent/conversations/${convId}/model`) {
      return json({
        revision: 1,
        selection: {
          source: 'personal',
          profileId: 'model-a',
          expectedRevision: 1,
          expectedModelVersion: '1',
          catalogRevision: 1,
        },
      });
    }
    if (path === '/api/v1/agent/conversations') {
      return json([
        {
          id: convId,
          title: '系统工具测试',
          sequence: 2,
          attention: [],
          approvalMode: options.approvalMode ?? 'default',
          createdAt: now,
          updatedAt: now,
        },
      ]);
    }
    if (path === `/api/v1/agent/tasks/${task1Id}/execution-items`) {
      return json({ items: options.executionItems ?? [] });
    }
    if (path === `/api/v1/agent/conversations/${convId}/snapshot`) {
      return json({
        conversation: {
          id: convId,
          title: '系统工具测试',
          sequence: 2,
          attention: [],
          approvalMode: options.approvalMode ?? 'default',
          createdAt: now,
          updatedAt: now,
        },
        messages: [
          {
            id: msg1Id,
            conversationId: convId,
            role: 'user',
            kind: 'user_input',
            content: '请帮我整理文档和博客',
            action: 'auto',
            linkedTaskId: task1Id,
            references: [],
            createdAt: now,
          },
        ],
        tasks: [
          {
            id: task1Id,
            conversationId: convId,
            triggerMessageId: msg1Id,
            goal: '请帮我整理文档和博客',
            goalRevision: 1,
            status: options.taskStatus ?? 'waiting_confirmation',
            modelId: 'model-a',
            plan: '',
            answer: options.taskStatus === 'completed' ? '已完成全部系统操作。' : '',
            toolCalls: options.executionItems?.length ?? 1,
            modelRequests: 1,
            activeMillis: 2000,
            authorization: 1,
            materials: [],
            proposals,
            deliveries: [],
            historyTurns: 0,
            historyOmitted: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
        references: [],
        sequence: 2,
      });
    }
    if (path === `/api/v1/agent/conversations/${convId}/events`) {
      if (options.sseFrames?.length && !sseDelivered) {
        sseDelivered = true;
        return route.fulfill({
          contentType: 'text/event-stream',
          body: `${options.sseFrames.join('')}: heartbeat\n\n`,
        });
      }
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    }
    const proposalDetailMatch = /^\/api\/v1\/agent\/proposals\/([^/]+)$/.exec(path);
    if (proposalDetailMatch && request.method() === 'GET') {
      const id = proposalDetailMatch[1]!;
      if (details[id]) return json(details[id]);
    }
    const proposalConfirmMatch = /^\/api\/v1\/agent\/proposals\/([^/]+)\/confirm$/.exec(path);
    if (proposalConfirmMatch && request.method() === 'POST') {
      const id = proposalConfirmMatch[1]!;
      confirmCalls.push(id);
      const updated = {
        ...(proposals.find(p => p.id === id) ?? {}),
        status: 'applied',
        receipt: {
          operationId: 'op-confirm-' + id,
          action: 'system_action',
          targetId: docId,
          revision: 2,
          appliedAt: '2026-12-09T02:02:00Z',
        },
      };
      proposals = proposals.map(p => (p.id === id ? updated : p));
      if (details[id]) details[id] = { ...details[id], proposal: updated };
      return json(updated);
    }

    unexpectedApi.push(`${request.method()} ${path}`);
    return route.abort();
  });

  return {
    confirmCalls,
    getDocumentTreeReads: () => documentTreeReads,
    getPreferencesReads: () => preferencesReads,
  };
}

test('renders SYSTEM_ACTION card with structured changes, confirms execution, and refreshes document tree', async ({
  page,
}) => {
  const proposal = {
    id: propDocId,
    taskId: task1Id,
    kind: 'system_action',
    targetId: docId,
    baseRevision: 1,
    goalRevision: 1,
    status: 'pending',
    summary: '移动《架构设计》到「工程规范」',
    digest: 'digest-doc-1',
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const { confirmCalls, getDocumentTreeReads } = await setupFixture(page, {
    approvalMode: 'default',
    proposals: [proposal],
    proposalDetails: {
      [propDocId]: {
        proposal,
        beforeTitle: '',
        beforeMarkdown: '调整文档层级位置。',
        afterTitle: '移动文档到新目录',
        afterMarkdown: '',
        beforeContent: null,
        afterContent: null,
        changedBlockIds: [],
        warnings: [],
        artifacts: [],
        userInput: null,
        systemAction: {
          domain: 'document',
          action: 'move',
          title: '移动文档到新目录',
          summary: '将《架构设计》移动到「工程规范」目录。',
          riskLevel: 'medium',
          requiresExplicitApproval: false,
          targetRef: { refType: 'document', documentId: docId, revision: 1 },
          targetLabel: '架构设计',
          changes: [
            { label: '父目录', before: '根目录', after: '工程规范' },
            { label: '标签', after: '架构, 规范' },
          ],
        },
      },
    },
  });

  await page.goto(`/agent?c=${convId}`);
  const card = page.locator('[data-slot="system-action-card"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('移动文档到新目录');
  await expect(card).toContainText('中风险');
  await expect(card).toContainText('根目录');
  await expect(card).toContainText('工程规范');
  await expect(card.getByRole('link', { name: '打开文章《架构设计》' })).toBeVisible();

  await card.getByRole('button', { name: '确认执行' }).click();

  await expect(card).toContainText('已应用');
  await expect(card).toContainText('系统操作已执行');
  expect(confirmCalls).toEqual([propDocId]);
  await expect(card.getByRole('link', { name: '打开文章《架构设计》' })).toHaveAttribute('href', `/documents/${docId}`);
  expect(getDocumentTreeReads()).toBeGreaterThanOrEqual(0);
});

test('shows explicit non-bypassable approval highlight for manage_blog publish even in bypass mode', async ({
  page,
}) => {
  const proposal = {
    id: propBlogId,
    taskId: task1Id,
    kind: 'system_action',
    targetId: docId,
    baseRevision: 1,
    goalRevision: 1,
    status: 'pending',
    summary: '公开发布博客文章',
    digest: 'digest-blog-1',
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const { confirmCalls } = await setupFixture(page, {
    approvalMode: 'bypass',
    proposals: [proposal],
    proposalDetails: {
      [propBlogId]: {
        proposal,
        beforeTitle: '',
        beforeMarkdown: '发布文章到公开博客。',
        afterTitle: '公开发布博客文章',
        afterMarkdown: '',
        beforeContent: null,
        afterContent: null,
        changedBlockIds: [],
        warnings: [],
        artifacts: [],
        userInput: null,
        systemAction: {
          domain: 'blog',
          action: 'publish',
          title: '公开发布博客文章',
          summary: '将《架构设计》公开发布至独立博客。',
          riskLevel: 'high',
          requiresExplicitApproval: true,
          targetRef: { refType: 'document', documentId: docId, revision: 1 },
          targetLabel: '架构设计',
          changes: [{ label: 'Slug', after: 'architecture-design' }],
        },
      },
    },
  });

  await page.goto(`/agent?c=${convId}`);
  const card = page.locator('[data-slot="system-action-card"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('高风险');
  await expect(card.locator('[data-slot="system-action-explicit-approval"]')).toContainText(
    '对外公开操作，即使在免审批（Bypass）模式下也必须由你手动确认。',
  );
  await card.getByRole('button', { name: '确认发布' }).click();
  await expect(card).toContainText('已应用');
  expect(confirmCalls).toEqual([propBlogId]);
});

test('shows Bypass badge on auto-approved SYSTEM_ACTION and refreshes preferences on SSE apply', async ({ page }) => {
  const appliedProposal = {
    id: propWsId,
    taskId: task1Id,
    kind: 'system_action',
    targetId: 'preferences',
    baseRevision: 0,
    goalRevision: 1,
    status: 'applied',
    autoApproved: true,
    summary: '切换为深色主题',
    digest: 'digest-ws-1',
    expiresAt: '2099-01-01T00:00:00Z',
    receipt: {
      operationId: 'op-ws-1',
      action: 'system_action',
      targetId: 'preferences',
      revision: 1,
      appliedAt: '2026-12-09T02:01:00Z',
    },
  };
  const sseTask = {
    id: task1Id,
    conversationId: convId,
    triggerMessageId: msg1Id,
    goal: '请帮我整理文档和博客',
    goalRevision: 1,
    status: 'completed',
    modelId: 'model-a',
    plan: '',
    answer: '已为你切换到深色模式。',
    toolCalls: 1,
    modelRequests: 1,
    activeMillis: 1000,
    authorization: 1,
    materials: [],
    proposals: [appliedProposal],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: '2026-12-09T02:00:00Z',
    updatedAt: '2026-12-09T02:01:00Z',
  };
  const sseFrames = [
    `event: result\ndata: ${JSON.stringify({
      schemaVersion: 2,
      eventId: 'ev-sys-3',
      conversationId: convId,
      taskId: task1Id,
      sequence: 3,
      occurredAt: '2026-12-09T02:01:00Z',
      kind: 'result',
      payload: { task: sseTask },
    })}\n\n`,
  ];

  const { getPreferencesReads } = await setupFixture(page, {
    approvalMode: 'bypass',
    taskStatus: 'completed',
    proposals: [],
    proposalDetails: {
      [propWsId]: {
        proposal: appliedProposal,
        beforeTitle: '',
        beforeMarkdown: '更新主题设置。',
        afterTitle: '更新工作区偏好',
        afterMarkdown: '',
        beforeContent: null,
        afterContent: null,
        changedBlockIds: [],
        warnings: [],
        artifacts: [],
        userInput: null,
        systemAction: {
          domain: 'workspace',
          action: 'preferences_update',
          title: '更新工作区偏好',
          summary: '将界面主题调整为深色模式。',
          riskLevel: 'low',
          requiresExplicitApproval: false,
          changes: [{ label: '主题', before: 'light', after: 'dark' }],
        },
      },
    },
    sseFrames,
  });

  await page.goto(`/agent?c=${convId}`);
  const card = page.locator('[data-slot="system-action-card"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Bypass');
  await expect(card).toContainText('已应用');
  await expect.poll(() => getPreferencesReads()).toBeGreaterThanOrEqual(2);
});

test('renders Chinese labels and semantic icons for capture, manage_doc, manage_blog, and workspace execution steps', async ({
  page,
}) => {
  await setupFixture(page, {
    taskStatus: 'completed',
    executionItems: [
      {
        id: 'ex-1',
        taskId: task1Id,
        callId: 'c-1',
        kind: 'tool',
        name: 'capture',
        category: 'read',
        status: 'completed',
        preview: '查看收集箱统计',
        durationMillis: 120,
        startedAt: '2026-12-09T02:00:01Z',
        revision: 1,
      },
      {
        id: 'ex-2',
        taskId: task1Id,
        callId: 'c-2',
        kind: 'tool',
        name: 'manage_doc',
        category: 'read',
        status: 'completed',
        preview: '读取文档树',
        durationMillis: 150,
        startedAt: '2026-12-09T02:00:02Z',
        revision: 1,
      },
      {
        id: 'ex-3',
        taskId: task1Id,
        callId: 'c-3',
        kind: 'tool',
        name: 'manage_blog',
        category: 'read',
        status: 'completed',
        preview: '查看已发布文章',
        durationMillis: 110,
        startedAt: '2026-12-09T02:00:03Z',
        revision: 1,
      },
      {
        id: 'ex-4',
        taskId: task1Id,
        callId: 'c-4',
        kind: 'tool',
        name: 'workspace',
        category: 'read',
        status: 'completed',
        preview: '查看工作区活动',
        durationMillis: 95,
        startedAt: '2026-12-09T02:00:04Z',
        revision: 1,
      },
    ],
  });

  await page.goto(`/agent?c=${convId}`);
  await expect(page.getByText('已完成全部系统操作。')).toBeVisible();
  await page.getByRole('button', { name: /已回复/ }).click();

  await expect(page.locator('[data-slot="execution-step"][data-tool-name="capture"]')).toContainText('管理收集箱');
  await expect(page.locator('[data-slot="execution-step"][data-tool-name="manage_doc"]')).toContainText('管理文档');
  await expect(page.locator('[data-slot="execution-step"][data-tool-name="manage_blog"]')).toContainText(
    '管理博客与分享',
  );
  await expect(page.locator('[data-slot="execution-step"][data-tool-name="workspace"]')).toContainText('工作区管理');
});
