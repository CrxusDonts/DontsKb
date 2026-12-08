import { expect, type Page, test } from '@playwright/test';

const convId = '08080000-0000-4000-8000-000000000001';
const ownerId = '08080000-0000-4000-8000-000000000002';
const docId = '08080000-0000-4000-8000-000000000003';
const task1Id = '08080000-0000-4000-8000-000000000011';
const task2Id = '08080000-0000-4000-8000-000000000012';
const msg1Id = '08080000-0000-4000-8000-000000000021';
const msgSteerId = '08080000-0000-4000-8000-000000000022';
const msg2Id = '08080000-0000-4000-8000-000000000023';
const proposal1Id = '08080000-0000-4000-8000-000000000031';

const unexpectedApi: string[] = [];
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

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
          token: 'scripted-edit-last-fixture',
          expiresAt: '2099-01-01T00:00:00Z',
          sessionId: 'scripted-session',
          user: { id: ownerId, username: 'fixture' },
        }),
      );
    },
    { origin: new URL(baseURL!).origin, ownerId },
  );

  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path === '/api/v1/auth/me') return json({ id: ownerId, username: 'fixture' });
    if (path === '/api/v1/settings/preferences')
      return json({ theme: 'light', documentFont: 'sans', documentWidth: 'standard' });
    if (path === '/api/v1/document-tree') return json([{ id: docId, title: 'Q4 路线图', parentId: null, position: 0 }]);
    if (path === '/api/v1/navigation') return json({ favorites: [], recent: [] });
    if (path === '/api/v1/workspace/activity')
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
    if (path === '/api/v1/captures') return json({ items: [], nextCursor: null });
    if (path === '/api/v1/captures/tags') return json({ items: [] });
    if (path === '/api/v1/captures/stats') return json({ total: 0, pinned: 0, archived: 0, trashed: 0 });
    if (path === '/api/v1/agent/memory-settings') return json({ enabled: true, revision: 1 });
    if (path === '/api/v1/agent/approval-settings')
      return json({ defaultMode: 'default', revision: 0, updatedAt: null });
    if (
      path === '/api/v1/agent/memories' ||
      path === '/api/v1/agent/connections' ||
      path === '/api/v1/agent/connection-options' ||
      path === '/api/v1/agent/skills'
    )
      return json([]);
    if (/\/conversations\/[^/]+\/schedules$/.test(path)) return json([]);
    unexpectedApi.push(`${route.request().method()} ${path}`);
    return route.abort();
  });
});

test.afterEach(() => expect(unexpectedApi, 'All API calls must be scripted').toEqual([]));

interface FixtureOptions {
  hasSideEffects?: boolean;
  withMemoryAndSteer?: boolean;
  sseFrames?: string[];
  conflictOnFirstReplace?: boolean;
}

async function setupAgentFixture(page: Page, options: FixtureOptions = {}) {
  const now = '2026-12-08T10:00:00Z';
  let modelRevision = 1;
  let currentProfileId = 'model-a';
  let snapshotSequence = 2;
  let conflictInjected = false;
  let sseDelivered = false;

  const baseTask = {
    id: task1Id,
    conversationId: convId,
    triggerMessageId: msg1Id,
    goal: options.withMemoryAndSteer ? '请总结路线图\n\n补充：加一个表格' : '请总结路线图要点',
    goalRevision: options.withMemoryAndSteer ? 2 : 1,
    status: 'completed',
    modelId: 'model-a',
    plan: '',
    answer: '这是第一版回答内容。',
    toolCalls: 1,
    modelRequests: 1,
    activeMillis: 1500,
    authorization: 1,
    materials: [],
    proposals: options.hasSideEffects
      ? [
          {
            id: proposal1Id,
            kind: 'document_edit',
            status: 'applied',
            summary: '已更新《Q4 路线图》',
            digest: 'digest-1',
            createdAt: '2026-12-08T10:00:03Z',
          },
        ]
      : [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: '2026-12-08T10:00:05Z',
  };

  let tasks: Record<string, unknown>[] = [baseTask];
  let messages: Record<string, unknown>[] = [
    {
      id: msg1Id,
      conversationId: convId,
      role: 'user',
      kind: 'user_input',
      content: '请总结路线图要点',
      action: 'auto',
      linkedTaskId: task1Id,
      references: [{ refType: 'document', documentId: docId, revision: 2 }],
      sentReferences: [
        {
          purpose: 'context',
          title: 'Q4 路线图',
          ref: { refType: 'document', documentId: docId, revision: 2 },
        },
      ],
      createdAt: now,
    },
    ...(options.withMemoryAndSteer
      ? [
          {
            id: msgSteerId,
            conversationId: convId,
            role: 'user',
            kind: 'user_input',
            content: '补充：加一个表格',
            action: 'steer',
            linkedTaskId: task1Id,
            references: [],
            createdAt: '2026-12-08T10:00:02Z',
          },
        ]
      : []),
  ];
  let memoryUpdates: Record<string, unknown>[] = options.withMemoryAndSteer
    ? [
        {
          taskId: task1Id,
          source: 'tool',
          occurredAt: '2026-12-08T10:00:04Z',
          items: [
            {
              id: 'mem-old-1',
              topic: '旧轮次记忆',
              content: '以后默认输出表格',
              revision: 1,
              action: 'saved',
              revoked: false,
            },
          ],
        },
      ]
    : [];

  const postedBodies: Record<string, unknown>[] = [];
  const conversationRecord = {
    id: convId,
    title: '路线图讨论',
    sequence: snapshotSequence,
    attention: [],
    approvalMode: 'default',
    createdAt: now,
    updatedAt: now,
  };

  await page.route('**/api/v1/agent/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (data: unknown, status = 200) => route.fulfill({ status, json: { code: 'success', desc: '', data } });

    if (path.endsWith('/execution-items')) return json({ items: [] });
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
          {
            id: 'model-b',
            name: '模型 Beta',
            revision: 1,
            configurationVersionId: '1',
            providerId: 'provider-a',
            modelName: 'beta',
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
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as { selection?: { profileId?: string } };
        if (body.selection?.profileId) currentProfileId = body.selection.profileId;
        modelRevision += 1;
      }
      return json({
        revision: modelRevision,
        selection: {
          source: 'personal',
          profileId: currentProfileId,
          expectedRevision: 1,
          expectedModelVersion: '1',
          catalogRevision: 1,
        },
      });
    }
    if (path === '/api/v1/agent/conversations') {
      return json([conversationRecord]);
    }
    if (path === `/api/v1/agent/proposals/${proposal1Id}`) {
      return json({
        id: proposal1Id,
        kind: 'document_edit',
        status: 'applied',
        summary: '已更新《Q4 路线图》',
        digest: 'digest-1',
        createdAt: '2026-12-08T10:00:03Z',
      });
    }
    if (path === `/api/v1/agent/conversations/${convId}/snapshot`) {
      return json({
        conversation: { ...conversationRecord, sequence: snapshotSequence },
        messages,
        tasks,
        memoryUpdates,
        references: [],
        sequence: snapshotSequence,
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
    if (path === `/api/v1/agent/conversations/${convId}/messages` && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>;
      postedBodies.push(body);
      if (options.conflictOnFirstReplace && body.replaceTaskId && !conflictInjected) {
        conflictInjected = true;
        return route.fulfill({
          status: 409,
          json: { code: 'operation_conflict', desc: '上一条消息状态已变化', data: null },
        });
      }
      const isReplace = Boolean(body.replaceTaskId);
      const nextTask = {
        ...baseTask,
        id: task2Id,
        triggerMessageId: msg2Id,
        goal: String(body.content ?? ''),
        goalRevision: 1,
        status: 'completed',
        modelId: currentProfileId,
        answer: isReplace ? '这是替换重跑后的新回答。' : '这是确认后重发的新回答。',
        proposals: [],
        createdAt: '2026-12-08T10:01:00Z',
        updatedAt: '2026-12-08T10:01:05Z',
      };
      const nextMsg = {
        id: msg2Id,
        conversationId: convId,
        operationId: String(body.operationId ?? ''),
        role: 'user',
        kind: 'user_input',
        content: String(body.content ?? ''),
        action: body.action ?? 'new_task',
        linkedTaskId: task2Id,
        references: [],
        createdAt: '2026-12-08T10:01:00Z',
      };
      if (isReplace) {
        tasks = [nextTask];
        messages = [nextMsg];
        memoryUpdates = [];
      } else {
        tasks = [...tasks, nextTask];
        messages = [...messages, nextMsg];
      }
      snapshotSequence += 3;
      return json({
        resolution: isReplace ? 'task_replaced' : 'task_created',
        supersededTaskId: isReplace ? String(body.replaceTaskId) : null,
        userMessage: nextMsg,
        assistantMessage: null,
        task: nextTask,
        sequence: snapshotSequence,
      });
    }
    return route.fallback();
  });

  return { postedBodies };
}

test('refills composer on edit, restores pre-edit draft on cancel, and toggles side-effect notice accurately', async ({
  page,
}) => {
  await setupAgentFixture(page, { hasSideEffects: true });
  await page.goto(`/agent?c=${convId}`);

  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await expect(page.getByText('这是第一版回答内容。')).toBeVisible();

  await input.fill('编辑前未发送的草稿');
  await page.getByRole('button', { name: '编辑消息' }).click();

  await expect(input).toHaveValue('请总结路线图要点');
  await expect(page.getByText('正在修改上一条消息')).toBeVisible();
  await expect(
    page.getByText('上一轮已保存的文档、记忆或定时任务不会自动撤销，发送后将基于当前最新状态重新生成。'),
  ).toBeVisible();
  await expect(page.getByLabel('已附加上下文')).toContainText('Q4 路线图');
  await expect(page.getByText('这是第一版回答内容。')).toBeVisible();

  await page.getByRole('button', { name: '取消' }).click();
  await expect(input).toHaveValue('编辑前未发送的草稿');
  await expect(page.getByText('正在修改上一条消息')).toBeHidden();
  await expect(page.getByText('这是第一版回答内容。')).toBeVisible();
});

test('edits text, switches model, and submits POST /messages with replaceTaskId and replaceTaskRevision', async ({
  page,
}) => {
  const { postedBodies } = await setupAgentFixture(page, { hasSideEffects: false });
  await page.goto(`/agent?c=${convId}`);

  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await expect(page.getByText('这是第一版回答内容。')).toBeVisible();

  await page.getByRole('button', { name: '编辑消息' }).click();
  await expect(page.getByText('正在修改上一条消息')).toBeVisible();
  await expect(
    page.getByText('上一轮已保存的文档、记忆或定时任务不会自动撤销，发送后将基于当前最新状态重新生成。'),
  ).toBeHidden();

  await input.fill('改用模型 Beta 总结路线图前三项');
  await page.getByRole('button', { name: '选择会话模型' }).click();
  await page.getByRole('option', { name: /模型 Beta/ }).click();
  await expect(page.getByRole('button', { name: '选择会话模型' })).toContainText('模型 Beta');

  await page.getByRole('button', { name: '发送' }).click();

  await expect(page.getByText('这是替换重跑后的新回答。')).toBeVisible();
  await expect(page.getByText('这是第一版回答内容。')).toBeHidden();
  await expect(page.getByText('正在修改上一条消息')).toBeHidden();

  expect(postedBodies).toHaveLength(1);
  expect(postedBodies[0]).toMatchObject({
    content: '改用模型 Beta 总结路线图前三项',
    replaceTaskId: task1Id,
    replaceTaskRevision: 1,
    expectedSelectionRevision: 2,
  });
});

test('replaces old turn immediately on live SSE supersededByTaskId without leaking old steer messages or memoryUpdates', async ({
  page,
}) => {
  const oldTaskSuperseded = {
    id: task1Id,
    conversationId: convId,
    triggerMessageId: msg1Id,
    goal: '请总结路线图\n\n补充：加一个表格',
    goalRevision: 2,
    status: 'completed',
    modelId: 'model-a',
    plan: '',
    answer: '这是第一版回答内容。',
    toolCalls: 1,
    modelRequests: 1,
    activeMillis: 1500,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    supersededByTaskId: task2Id,
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:06Z',
  };
  const newUserMsg = {
    id: msg2Id,
    conversationId: convId,
    role: 'user',
    kind: 'user_input',
    content: '另一标签页修改后的提问',
    action: 'new_task',
    linkedTaskId: task2Id,
    references: [],
    createdAt: '2026-12-08T10:01:00Z',
  };
  const newTask = {
    ...oldTaskSuperseded,
    id: task2Id,
    triggerMessageId: msg2Id,
    goal: '另一标签页修改后的提问',
    goalRevision: 1,
    answer: '另一标签页生成的新回答。',
    supersededByTaskId: null,
    createdAt: '2026-12-08T10:01:00Z',
    updatedAt: '2026-12-08T10:01:05Z',
  };
  const sseFrames = [
    `event: task\ndata: ${JSON.stringify({
      schemaVersion: 2,
      eventId: 'ev-3',
      conversationId: convId,
      taskId: task1Id,
      sequence: 3,
      occurredAt: '2026-12-08T10:01:00Z',
      kind: 'task',
      payload: { task: oldTaskSuperseded },
    })}\n\n`,
    `event: message\ndata: ${JSON.stringify({
      schemaVersion: 2,
      eventId: 'ev-4',
      conversationId: convId,
      taskId: null,
      sequence: 4,
      occurredAt: '2026-12-08T10:01:00Z',
      kind: 'message',
      payload: { message: newUserMsg },
    })}\n\n`,
    `event: task\ndata: ${JSON.stringify({
      schemaVersion: 2,
      eventId: 'ev-5',
      conversationId: convId,
      taskId: task2Id,
      sequence: 5,
      occurredAt: '2026-12-08T10:01:05Z',
      kind: 'task',
      payload: { task: newTask },
    })}\n\n`,
  ];

  await setupAgentFixture(page, { withMemoryAndSteer: true, sseFrames });
  await page.goto(`/agent?c=${convId}`);

  await expect(page.getByText('另一标签页修改后的提问')).toBeVisible();
  await expect(page.getByText('另一标签页生成的新回答。')).toBeVisible();
  await expect(page.getByText('这是第一版回答内容。')).toBeHidden();
  await expect(page.getByText('补充：加一个表格')).toBeHidden();
  await expect(page.getByText('旧轮次记忆')).toBeHidden();
  await expect(page.getByText(/已记住|更新了.*条记忆/)).toBeHidden();
});

test('recovers cleanly from 409 operation_conflict by preserving input and allowing normal resend', async ({
  page,
}) => {
  const { postedBodies } = await setupAgentFixture(page, { conflictOnFirstReplace: true });
  await page.goto(`/agent?c=${convId}`);

  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await expect(page.getByText('这是第一版回答内容。')).toBeVisible();

  await page.getByRole('button', { name: '编辑消息' }).click();
  await expect(page.getByText('正在修改上一条消息')).toBeVisible();
  await input.fill('冲突后保留并重发的问题');
  await page.getByRole('button', { name: '发送' }).click();

  await expect(page.getByText('上一条消息状态已变化，请确认后重发')).toBeVisible();
  await expect(input).toHaveValue('冲突后保留并重发的问题');
  await expect(page.getByText('正在修改上一条消息')).toBeHidden();

  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.getByText('这是确认后重发的新回答。')).toBeVisible();

  expect(postedBodies).toHaveLength(2);
  expect(postedBodies[0]).toMatchObject({
    content: '冲突后保留并重发的问题',
    replaceTaskId: task1Id,
    replaceTaskRevision: 1,
  });
  expect(postedBodies[1]?.replaceTaskId).toBeUndefined();
});
