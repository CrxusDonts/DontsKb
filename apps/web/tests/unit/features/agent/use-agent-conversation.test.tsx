// These fixtures exercise deferred Agent sources with the capability explicitly enabled.
vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentProvider } from '../../../../src/features/agent/agent-provider';
import {
  mergeAgentSnapshot,
  requireAgentData,
  useAgentConversation,
} from '../../../../src/features/agent/use-agent-conversation';
import { authenticatedFetch } from '../../../../src/features/auth/auth-client';
import { deferred } from '../../../support/deferred';

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api, useBackendClient: () => api }));
vi.mock('../../../../src/features/assets/asset-api', () => ({ createAssetApi: () => ({}) }));
vi.mock('../../../../src/features/auth/auth-client', async () =>
  (await import('../../../support/auth-client-stub')).authClientStub(),
);
function message(id: string) {
  return {
    id,
    runId: id,
    role: 'user',
    text: id,
    createdAt: `2026-09-09T00:00:${id.padStart(2, '0')}.000Z`,
    contexts: [],
  };
}
function snapshot(id = 'a', sequence = 1, ids = ['30', '31']) {
  return {
    conversation: { id },
    sequence,
    messages: ids.map(message),
    nextMessageCursor: ids[0],
    runs: [],
    proposals: [],
  };
}

it('preserves Problem Details fields when an Agent request fails', () => {
  expect(() =>
    requireAgentData({
      error: {
        status: 409,
        code: 'AGENT_CONFLICT',
        detail: '提案已被其他操作处理',
      },
    }),
  ).toThrow(
    expect.objectContaining({
      name: 'AgentRequestError',
      message: '提案已被其他操作处理',
      status: 409,
      code: 'AGENT_CONFLICT',
    }),
  );
});
beforeEach(() => {
  api.GET.mockReset();
  api.GET.mockImplementation(async (path: string, options: { params?: { path?: { id: string } } }) => ({
    data: path === '/api/v1/settings' ? { connections: [], defaultModelId: null } : snapshot(options?.params?.path?.id),
  }));
});
afterEach(cleanup);
async function setup() {
  const view = renderHook(() => useAgentConversation(), { wrapper: AgentProvider });
  act(() => view.result.current.setConversationId('a'));
  await waitFor(() => expect(view.result.current.snapshot?.conversation.id).toBe('a'));
  return view;
}
it('keeps loaded history on refresh, deduplicates overlapping messages, and ignores an older snapshot', async () => {
  const { result } = await setup();
  api.GET.mockResolvedValueOnce({ data: { items: ['28', '29', '30'].map(message), nextCursor: '28' } });
  await act(() => result.current.loadEarlier());
  api.GET.mockResolvedValueOnce({ data: snapshot('a', 3, ['31', '32']) });
  await act(() => result.current.refresh());
  expect(result.current.snapshot?.messages.map(item => item.id)).toEqual(['28', '29', '30', '31', '32']);
  expect(result.current.snapshot?.nextMessageCursor).toBe('28');
  api.GET.mockResolvedValueOnce({ data: snapshot('a', 2, ['30', '31']) });
  await act(() => result.current.refresh());
  expect(result.current.snapshot?.sequence).toBe(3);
  expect(result.current.snapshot?.messages.at(-1)?.id).toBe('32');
});
it('deduplicates in-flight paging and supports retry after failure', async () => {
  const { result } = await setup();
  const request = deferred<{ error: string }>();
  api.GET.mockReturnValueOnce(request.promise);
  let first!: ReturnType<typeof result.current.loadEarlier>;
  act(() => {
    first = result.current.loadEarlier();
    void result.current.loadEarlier();
  });
  expect(api.GET.mock.calls.filter(([path]) => path.endsWith('/messages'))).toHaveLength(1);
  await act(async () => {
    request.resolve({ error: 'offline' });
    await first;
  });
  expect(result.current.earlierError).toContain('重试');
  expect(result.current.loadingEarlier).toBe(false);
  api.GET.mockResolvedValueOnce({ data: { items: [message('29')], nextCursor: null } });
  await act(() => result.current.loadEarlier());
  expect(result.current.earlierError).toBe('');
  expect(result.current.snapshot?.nextMessageCursor).toBeNull();
});
it('ignores paging and snapshot responses from a previous selection even after returning to the same conversation', async () => {
  const { result } = await setup();
  const page = deferred<unknown>();
  const refresh = deferred<unknown>();
  api.GET.mockReturnValueOnce(page.promise).mockReturnValueOnce(refresh.promise);
  let loading!: ReturnType<typeof result.current.loadEarlier>;
  let refreshing!: ReturnType<typeof result.current.refresh>;
  act(() => {
    loading = result.current.loadEarlier();
    refreshing = result.current.refresh();
  });
  act(() => result.current.setConversationId('b'));
  await waitFor(() => expect(result.current.snapshot?.conversation.id).toBe('b'));
  act(() => result.current.setConversationId('a'));
  await waitFor(() => expect(result.current.snapshot?.conversation.id).toBe('a'));
  await act(async () => {
    page.resolve({ data: { items: [message('01')], nextCursor: null } });
    refresh.resolve({ data: snapshot('a', 99, ['59']) });
    await loading;
    await refreshing;
  });
  expect(result.current.snapshot?.messages.map(item => item.id)).toEqual(['30', '31']);
  expect(result.current.snapshot?.sequence).toBe(1);
  expect(result.current.loadingEarlier).toBe(false);
});

it('preserves server sequence order even when timestamps match and UUID order differs', () => {
  const previous = snapshot('a', 1, ['z', 'm']);
  const next = snapshot('a', 2, ['m', 'a']);
  for (const item of [...previous.messages, ...next.messages]) item.createdAt = '2026-09-09T00:00:00Z';
  const result = mergeAgentSnapshot(
    previous as unknown as Parameters<typeof mergeAgentSnapshot>[1],
    next as unknown as Parameters<typeof mergeAgentSnapshot>[1],
  );
  expect(result.messages.map(item => item.id)).toEqual(['z', 'm', 'a']);
});
it('resets to the new window and its cursor when a disconnected refresh has a gap', () => {
  const previous = { ...snapshot('a', 1, ['01', '30']), nextMessageCursor: null };
  const next = snapshot('a', 2, ['41', '70']);
  const result = mergeAgentSnapshot(
    previous as unknown as Parameters<typeof mergeAgentSnapshot>[1],
    next as unknown as Parameters<typeof mergeAgentSnapshot>[1],
  );
  expect(result.messages.map(item => item.id)).toEqual(['41', '70']);
  expect(result.nextMessageCursor).toBe('41');
});

it('uses the fresh history cursor when an empty conversation gains a full message window', () => {
  const previous = { ...snapshot('a', 1, []), nextMessageCursor: null };
  const next = snapshot('a', 2, ['41', '70']);
  const result = mergeAgentSnapshot(
    previous as unknown as Parameters<typeof mergeAgentSnapshot>[1],
    next as unknown as Parameters<typeof mergeAgentSnapshot>[1],
  );
  expect(result.nextMessageCursor).toBe('41');
  expect(result.messages.map(item => item.id)).toEqual(['41', '70']);
});

it('sends explicit refinement atomically without first rejecting the selected proposal', async () => {
  const { result } = await setup();
  const next = { ...snapshot(), proposals: [{ id: 'proposal', status: 'pending', digest: 'digest' }] };
  api.GET.mockResolvedValue({ data: next });
  await act(() => result.current.refresh());
  api.POST.mockResolvedValue({ data: { id: 'new-run' } });
  act(() =>
    result.current.updateDraft({ text: '保留上一版，再精简结尾', refineProposalId: 'proposal', modelId: 'fixture' }),
  );
  await act(() => result.current.send());
  expect(api.POST).toHaveBeenCalledTimes(1);
  expect(api.POST).toHaveBeenCalledWith(
    '/api/v1/agent/conversations/{id}/messages',
    expect.objectContaining({
      body: expect.objectContaining({ refineProposalId: 'proposal', text: '保留上一版，再精简结尾' }),
    }),
  );
  expect(result.current.draft.refineProposalId).toBeUndefined();
});

it('sends a read-only follow-up without implicitly rejecting a pending suggestion', async () => {
  const { result } = await setup();
  api.GET.mockResolvedValue({
    data: { ...snapshot(), proposals: [{ id: 'proposal', status: 'pending', digest: 'digest' }] },
  });
  await act(() => result.current.refresh());
  api.POST.mockResolvedValue({ data: { id: 'new-run' } });
  act(() => result.current.updateDraft({ text: '这份建议为什么这样改？', mode: 'ask' }));
  await act(() => result.current.send());
  expect(api.POST).toHaveBeenCalledTimes(1);
  expect(api.POST).toHaveBeenCalledWith(
    '/api/v1/agent/conversations/{id}/messages',
    expect.objectContaining({ body: expect.objectContaining({ mode: 'ask' }) }),
  );
  expect(result.current.snapshot?.proposals[0]?.status).toBe('pending');
});

it.each(['mode', 'remove'] as const)('does not revive an asynchronous selection after user %s change', async change => {
  const { result } = await setup();
  const context = { kind: 'selection', documentId: 'doc', text: 'Selected', baseRevision: 1 };
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: { operationId: 'operation', mode: 'edit', text: '精简选区', context, preparing: true },
      }),
    ),
  );
  expect(result.current.draft.selectionPreparing).toBe(true);
  act(() => result.current.updateDraft(change === 'mode' ? { mode: 'ask' } : { contexts: [], mode: 'ask' }));
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: { operationId: 'operation', mode: 'edit', context: { ...context, baseRevision: 2 }, settled: true },
      }),
    ),
  );
  expect(result.current.draft.mode).toBe('ask');
  expect(result.current.draft.selectionPreparing).toBe(false);
  expect(result.current.draft.contexts).toHaveLength(change === 'remove' ? 0 : 1);
  if (change === 'mode') expect(result.current.draft.contexts[0]?.baseRevision).toBe(1);
});

it('preserves a reference material and user input while an exact selection finishes preparing', async () => {
  const { result } = await setup();
  const context = { kind: 'selection', documentId: 'doc', text: 'Selected', baseRevision: 1 };
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: { operationId: 'operation', mode: 'edit', text: '精简选区', context, preparing: true },
      }),
    ),
  );
  act(() => {
    result.current.addContext({ kind: 'document', documentId: 'doc', baseRevision: 1 });
    result.current.updateDraft({ text: '我正在进一步补充要求' });
  });
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: {
          operationId: 'operation',
          mode: 'edit',
          text: '精简选区',
          context: { ...context, baseRevision: 2 },
          settled: true,
        },
      }),
    ),
  );
  expect(result.current.draft.contexts.map(item => item.kind)).toEqual(['selection', 'document']);
  expect(result.current.draft.contexts[0]?.baseRevision).toBe(2);
  expect(result.current.draft.text).toBe('我正在进一步补充要求');
});

it('publishes send feedback before a slow request and preserves input typed while it is pending', async () => {
  const { result } = await setup();
  const request = deferred<{ data: { id: string } }>();
  api.POST.mockReturnValueOnce(request.promise);
  act(() => result.current.updateDraft({ text: '第一条请求', modelId: 'fixture' }));

  let sending!: ReturnType<typeof result.current.send>;
  act(() => {
    sending = result.current.send();
  });
  expect(result.current.sending).toBe(true);
  expect(result.current.sendFeedback).toMatchObject({ phase: 'preparing', draft: { text: '第一条请求' }, owner: 'a' });
  await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
  expect(result.current.sendFeedback?.phase).toBe('sending');

  act(() => result.current.updateDraft({ text: '等待时写下的下一条' }));
  await act(async () => {
    request.resolve({ data: { id: 'run' } });
    await sending;
  });
  expect(result.current.draft.text).toBe('等待时写下的下一条');
  expect(result.current.sendFeedback).toBeNull();
});

function sentMessageBody() {
  const call = api.POST.mock.calls.find((entry: unknown[]) => entry[0] === '/api/v1/agent/conversations/{id}/messages');
  if (!call) throw new Error('The message request was never sent.');
  return (call[1] as { body: Record<string, unknown> }).body;
}
function settingsWithDefaultModel(modelId: string) {
  return {
    connections: [
      {
        id: 'deepseek',
        name: 'DeepSeek',
        enabled: true,
        models: [{ id: modelId, name: modelId, enabled: true, supportsImages: false }],
      },
    ],
    defaultModelId: modelId,
  };
}
async function mountWithSettings(settings: unknown) {
  api.GET.mockImplementation(async (path: string, options: { params?: { path?: { id: string } } }) => ({
    data: path === '/api/v1/settings' ? settings : snapshot(options?.params?.path?.id),
  }));
  const view = renderHook(() => useAgentConversation(), { wrapper: AgentProvider });
  act(() => view.result.current.setConversationId('a'));
  await waitFor(() => expect(view.result.current.snapshot?.conversation.id).toBe('a'));
  api.POST.mockResolvedValue({ data: { id: 'run' } });
  return view;
}

it('omits modelId while settings are still loading so the workspace default can apply', async () => {
  api.GET.mockImplementation((path: string, options: { params?: { path?: { id: string } } }) =>
    path === '/api/v1/settings'
      ? new Promise(() => {})
      : Promise.resolve({ data: snapshot(options?.params?.path?.id) }),
  );
  const view = renderHook(() => useAgentConversation(), { wrapper: AgentProvider });
  act(() => view.result.current.setConversationId('a'));
  await waitFor(() => expect(view.result.current.snapshot?.conversation.id).toBe('a'));
  expect(view.result.current.selectedModelId).toBe('');
  api.POST.mockResolvedValue({ data: { id: 'run' } });
  act(() => view.result.current.updateDraft({ text: '精简开头' }));
  await act(() => view.result.current.send());
  expect(sentMessageBody()).not.toHaveProperty('modelId');
});

it('sends the workspace default model when the user has not picked one', async () => {
  const view = await mountWithSettings(settingsWithDefaultModel('deepseek-chat'));
  await waitFor(() => expect(view.result.current.selectedModelId).toBe('deepseek-chat'));
  act(() => view.result.current.updateDraft({ text: '精简开头' }));
  await act(() => view.result.current.send());
  expect(sentMessageBody().modelId).toBe('deepseek-chat');
});

it('omits modelId rather than sending an empty string when no model is enabled', async () => {
  const view = await mountWithSettings({ connections: [], defaultModelId: null });
  act(() => view.result.current.updateDraft({ text: '精简开头' }));
  await act(() => view.result.current.send());
  expect(view.result.current.selectedModelId).toBe('');
  expect(sentMessageBody()).not.toHaveProperty('modelId');
});

it('loads run, proposal and task metadata with older messages and retains it across live refreshes', async () => {
  const { result } = await setup();
  api.GET.mockResolvedValueOnce({
    data: {
      items: [message('29')],
      nextCursor: null,
      runs: [{ id: 'old-run', status: 'completed' }],
      proposals: [{ id: 'old-proposal', runId: 'old-run', status: 'applied' }],
      tasks: [{ id: 'old-task', runId: 'old-run' }],
      artifacts: [
        { id: 'old-artifact', taskId: 'old-task', revision: 1 },
        { id: 'old-artifact', taskId: 'old-task', revision: 2 },
      ],
    },
  });
  await act(() => result.current.loadEarlier());
  expect(result.current.snapshot?.runs.map(run => run.id)).toContain('old-run');
  expect(result.current.snapshot?.proposals.map(proposal => proposal.id)).toContain('old-proposal');
  api.GET.mockResolvedValueOnce({
    data: { ...snapshot('a', 3), runs: [{ id: 'new-run', status: 'running' }], tasks: [], artifacts: [] },
  });
  await act(() => result.current.refresh());
  expect(result.current.snapshot?.runs.map(run => run.id)).toEqual(['old-run', 'new-run']);
  expect(result.current.snapshot?.tasks?.map(task => task.id)).toEqual(['old-task']);
  expect(result.current.snapshot?.artifacts?.map(artifact => artifact.revision)).toEqual([1, 2]);
});

it('reuses the approval identity after a lost response and a hook remount', async () => {
  const proposal = { id: '76f0a9d5-5d55-4e48-9d70-9e0294101fe5', digest: 'immutable' } as Parameters<
    ReturnType<typeof useAgentConversation>['decide']
  >[0];
  api.POST.mockRejectedValueOnce(new Error('lost response')).mockResolvedValue({ data: { status: 'applied' } });
  const first = await setup();
  await expect(first.result.current.decide(proposal, true)).rejects.toThrow('lost response');
  const original = api.POST.mock.calls.at(-1)![1].body;
  first.unmount();
  const second = await setup();
  await second.result.current.decide(proposal, true);
  expect(api.POST.mock.calls.at(-1)![1].body).toEqual(original);
});

it('starts streaming at the snapshot cursor and restores unfinished text without replaying history', async () => {
  api.GET.mockImplementation(async (path: string) => ({
    data:
      path === '/api/v1/settings'
        ? { connections: [] }
        : { ...snapshot('a', 42), live: { active: 'Already streamed' } },
  }));
  vi.mocked(authenticatedFetch).mockClear();
  const view = await setup();
  await waitFor(() => expect(authenticatedFetch).toHaveBeenCalled());
  expect(vi.mocked(authenticatedFetch).mock.calls.at(-1)![0]).toContain('after=42');
  expect(view.result.current.live).toEqual({ active: 'Already streamed' });
});

it('reconciles an existing server decision identity after upgrading the client', async () => {
  const proposal = {
    id: 'p',
    digest: 'immutable',
    decisionOperationId: '475e6d20-6772-40e8-ae0d-8b66c6956a58',
  } as Parameters<ReturnType<typeof useAgentConversation>['decide']>[0];
  api.POST.mockResolvedValue({ data: { status: 'applied' } });
  const view = await setup();
  await view.result.current.decide(proposal, true);
  expect(api.POST.mock.calls.at(-1)![1].body.clientOperationId).toBe(proposal.decisionOperationId);
});

it('ignores historic SSE deltas and snapshots older than the observed live cursor', async () => {
  api.GET.mockImplementation(async (path: string) => ({
    data: path === '/api/v1/settings' ? { connections: [] } : { ...snapshot('a', 42), live: { active: '正在' } },
  }));
  const frames = [
    {
      schemaVersion: 1,
      conversationId: 'a',
      runId: 'old',
      sequence: 10,
      type: 'text_delta',
      payload: { text: '历史答案' },
    },
    {
      schemaVersion: 1,
      conversationId: 'a',
      runId: 'active',
      sequence: 43,
      type: 'text_delta',
      payload: { text: '回答' },
    },
  ]
    .map(event => `data: ${JSON.stringify(event)}\n\n`)
    .join('');
  vi.mocked(authenticatedFetch).mockResolvedValueOnce(new Response(frames));
  const view = await setup();
  await waitFor(() => expect(view.result.current.live).toEqual({ active: '正在回答' }));
  api.GET.mockResolvedValueOnce({ data: { ...snapshot('a', 42), live: { active: '正在' } } });
  await act(() => view.result.current.refresh());
  expect(view.result.current.live).toEqual({ active: '正在回答' });
  api.GET.mockResolvedValueOnce({ data: { ...snapshot('a', 44), live: { active: '正在回答更多' } } });
  await act(() => view.result.current.refresh());
  expect(view.result.current.live).toEqual({ active: '正在回答更多' });
  expect(view.result.current.events.map(event => event.sequence)).toEqual([43]);
});

it('accepts newer run metadata from a slow snapshot without replacing fresher SSE text or phase', async () => {
  vi.mocked(authenticatedFetch).mockResolvedValueOnce(
    new Response(
      `data: ${JSON.stringify({ schemaVersion: 1, conversationId: 'a', runId: 'new-run', sequence: 3, type: 'text_delta', payload: { text: '传输期间的新文本' } })}\n\ndata: ${JSON.stringify({ schemaVersion: 1, conversationId: 'a', runId: 'new-run', sequence: 4, type: 'response_phase', payload: { phase: 'checking' } })}\n\n`,
    ),
  );
  const view = await setup();
  await waitFor(() => expect(view.result.current.live['new-run']).toBe('传输期间的新文本'));
  api.GET.mockResolvedValueOnce({
    data: {
      ...snapshot('a', 2),
      runs: [{ id: 'new-run', status: 'running' }],
      live: { 'new-run': '旧文本' },
      responsePhases: { 'new-run': 'generating' },
    },
  });
  await act(() => view.result.current.refresh());
  expect(view.result.current.snapshot?.runs).toEqual([{ id: 'new-run', status: 'running' }]);
  expect(view.result.current.live['new-run']).toBe('传输期间的新文本');
  expect(view.result.current.responsePhases['new-run']).toBe('checking');
  api.GET.mockResolvedValueOnce({ data: snapshot('a', 1) });
  await act(() => view.result.current.refresh());
  expect(view.result.current.snapshot?.runs).toEqual([{ id: 'new-run', status: 'running' }]);
});

it('restores checking phase and replaces a repaired draft without replaying its prefix', async () => {
  api.GET.mockImplementation(async (path: string) => ({
    data:
      path === '/api/v1/settings'
        ? { connections: [] }
        : { ...snapshot('a', 42), live: { active: '旧草稿' }, responsePhases: { active: 'checking' } },
  }));
  const view = await setup();
  expect(view.result.current.responsePhases).toEqual({ active: 'checking' });
  const frames = [
    { sequence: 43, type: 'text_replace', payload: { text: '修正版' } },
    { sequence: 44, type: 'text_delta', payload: { text: '回答' } },
    { sequence: 45, type: 'response_phase', payload: { phase: 'repairing' } },
  ]
    .map(event => `data: ${JSON.stringify({ schemaVersion: 1, conversationId: 'a', runId: 'active', ...event })}\n\n`)
    .join('');
  vi.mocked(authenticatedFetch).mockResolvedValueOnce(new Response(frames));
  view.unmount();
  const second = await setup();
  await waitFor(() => expect(second.result.current.live).toEqual({ active: '修正版回答' }));
  expect(second.result.current.responsePhases).toEqual({ active: 'repairing' });
});

it('pages interrupted text without overwriting the active stream or its cursor', async () => {
  api.GET.mockImplementation(async (path: string) => ({
    data:
      path === '/api/v1/settings'
        ? { connections: [] }
        : {
            ...snapshot('a', 42),
            runs: [{ id: 'active', status: 'running' }],
            live: { active: '当前正文' },
            responsePhases: { active: 'generating' },
          },
  }));
  const { result } = await setup();
  api.GET.mockResolvedValueOnce({
    data: {
      items: [message('20')],
      nextCursor: '20',
      runs: [
        { id: 'old', status: 'interrupted' },
        { id: 'active', status: 'running' },
      ],
      proposals: [],
      live: { old: '停止的片段', active: '过时前缀' },
      responsePhases: { old: 'checking', active: 'repairing' },
      sequence: 1,
    },
  });
  await act(() => result.current.loadEarlier());
  expect(result.current.live).toEqual({ old: '停止的片段', active: '当前正文' });
  expect(result.current.responsePhases).toEqual({ old: 'checking', active: 'generating' });
  expect(result.current.snapshot?.sequence).toBe(42);
  api.GET.mockResolvedValueOnce({
    data: {
      ...snapshot('a', 43),
      runs: [{ id: 'active', status: 'running' }],
      live: { active: '更新正文' },
      responsePhases: { active: 'checking' },
    },
  });
  await act(() => result.current.refresh());
  expect(result.current.live).toEqual({ old: '停止的片段', active: '更新正文' });
  expect(result.current.responsePhases).toEqual({ old: 'checking', active: 'checking' });
});

it('resets a submitted refinement scope for the next natural question without clearing newer input', async () => {
  const { result } = await setup();
  const request = deferred<{ data: { id: string } }>();
  api.POST.mockReturnValueOnce(request.promise);
  act(() =>
    result.current.updateDraft({
      text: '把建议缩短',
      mode: 'auto',
      refineProposalId: 'proposal',
      editTargetDocumentId: 'original',
    }),
  );
  let sending!: ReturnType<typeof result.current.send>;
  act(() => {
    sending = result.current.send();
  });
  await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
  act(() => result.current.updateDraft({ text: '现在解释另一篇文章' }));
  await act(async () => {
    request.resolve({ data: { id: 'new-run' } });
    await sending;
  });
  expect(result.current.draft).toMatchObject({ text: '现在解释另一篇文章', mode: 'auto' });
  expect(result.current.draft.editTargetDocumentId).toBeUndefined();
  expect(result.current.draft.refineProposalId).toBeUndefined();
});

it('does not release a newer selection checkpoint when an earlier request to the same article returns', async () => {
  const { result } = await setup();
  const context = { kind: 'selection', documentId: 'doc', baseRevision: 1, text: '第一段' };
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: { operationId: 'first', mode: 'edit', text: '精简第一段', context, preparing: true },
      }),
    ),
  );
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: { operationId: 'first', mode: 'edit', context, settled: true },
      }),
    ),
  );
  const request = deferred<{ data: { id: string } }>();
  api.POST.mockReturnValueOnce(request.promise);
  let sending!: ReturnType<typeof result.current.send>;
  act(() => {
    sending = result.current.send();
  });
  await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: {
          operationId: 'second',
          mode: 'edit',
          text: '润色第二段',
          context: { ...context, text: '第二段', baseRevision: 2 },
          preparing: true,
        },
      }),
    ),
  );
  await act(async () => {
    request.resolve({ data: { id: 'old-run' } });
    await sending;
  });
  expect(result.current.draft).toMatchObject({
    mode: 'edit',
    selectionOperationId: 'second',
    selectionPreparing: true,
    editTargetDocumentId: 'doc',
  });
  expect(result.current.draft.text).toContain('润色第二段');
  act(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: {
          operationId: 'second',
          mode: 'edit',
          context: { ...context, text: '第二段', baseRevision: 3 },
          settled: true,
        },
      }),
    ),
  );
  expect(result.current.draft.selectionPreparing).toBe(false);
  expect(result.current.draft.contexts[0]?.baseRevision).toBe(3);
});
