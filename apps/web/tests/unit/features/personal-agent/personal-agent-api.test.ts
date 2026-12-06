import { BackendApiError, createBackendClient } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { createPersonalAgentApi } from '../../../../src/features/personal-agent/personal-agent-api';
import { TaskResyncRequired } from '../../../../src/features/personal-agent/runtime/task-stream';

it('posts unified conversation messages with typed WorkRefs and queries conversation references', async () => {
  const POST = vi.fn().mockResolvedValue({ response: { ok: true }, data: { code: 'success', desc: '', data: {} } });
  const PUT = vi.fn().mockResolvedValue({ response: { ok: true }, data: { code: 'success', desc: '', data: {} } });
  const GET = vi.fn().mockResolvedValue({ response: { ok: true }, data: { code: 'success', desc: '', data: [] } });
  const api = createPersonalAgentApi(
    { POST, PUT, GET } as unknown as ReturnType<typeof createBackendClient>,
    fetch,
    'http://local',
  );
  await api.postMessage('c', {
    operationId: 'operation',
    content: '修改文章',
    action: 'auto',
    rework: false,
    contextRefs: [
      { refType: 'document', documentId: 'doc', revision: 2 },
      { refType: 'capture', captureId: 'capture', revision: 1 },
    ],
  });
  expect(POST).toHaveBeenCalledWith('/api/v1/agent/conversations/{id}/messages', {
    params: { path: { id: 'c' } },
    body: {
      operationId: 'operation',
      content: '修改文章',
      action: 'auto',
      rework: false,
      contextRefs: [
        { refType: 'document', documentId: 'doc', revision: 2 },
        { refType: 'capture', captureId: 'capture', revision: 1 },
      ],
    },
  });

  await api.listReferences('c', { q: '访谈', type: 'material', limit: 20 });
  expect(GET).toHaveBeenCalledWith('/api/v1/agent/conversations/{id}/references', {
    params: {
      path: { id: 'c' },
      query: { q: '访谈', type: 'material', limit: 20 },
    },
  });

  const controller = new AbortController();
  await api.delegatedTaskDetail('t-1', 'child-1', undefined, controller.signal);
  expect(GET).toHaveBeenCalledWith('/api/v1/agent/tasks/{id}/delegated/{childId}', {
    params: { path: { id: 't-1', childId: 'child-1' } },
    signal: controller.signal,
  });

  await api.delegatedTaskDetail('t-1', 'child-1', 3, controller.signal);
  expect(GET).toHaveBeenCalledWith('/api/v1/agent/tasks/{id}/delegated/{childId}', {
    params: { path: { id: 't-1', childId: 'child-1' }, query: { afterStep: 3 } },
    signal: controller.signal,
  });

  await api.cancelDelegatedTask('t-1', 'child-1');
  expect(POST).toHaveBeenCalledWith('/api/v1/agent/tasks/{id}/delegated/{childId}/cancel', {
    params: { path: { id: 't-1', childId: 'child-1' } },
  });

  await api.compactConversation('c', { operationId: 'op-compact-1', instruction: '保留接口与架构决策' });
  expect(POST).toHaveBeenCalledWith('/api/v1/agent/conversations/{id}/compactions', {
    params: { path: { id: 'c' } },
    body: { operationId: 'op-compact-1', instruction: '保留接口与架构决策' },
    signal: expect.any(AbortSignal),
  });

  await api.updateReasoningEffort('c', 'xhigh');
  expect(PUT).toHaveBeenCalledWith('/api/v1/agent/conversations/{id}/reasoning-effort', {
    params: { path: { id: 'c' } },
    body: { reasoningEffort: 'xhigh' },
  });

  await api.updateReasoningEffort('c', null);
  expect(PUT).toHaveBeenCalledWith('/api/v1/agent/conversations/{id}/reasoning-effort', {
    params: { path: { id: 'c' } },
    body: { reasoningEffort: null },
  });

  await api.create('op-create-effort', undefined, 'bypass', 'high');
  expect(POST).toHaveBeenCalledWith('/api/v1/agent/conversations', {
    body: {
      operationId: 'op-create-effort',
      initialApprovalMode: 'bypass',
      initialReasoningEffort: 'high',
    },
  });

  await api.embeddingSettings(controller.signal);
  expect(GET).toHaveBeenCalledWith('/api/v1/agent/embedding-settings', {
    signal: controller.signal,
  });

  await api.updateEmbeddingSettings({
    operationId: 'op-embed-1',
    baseRevision: 1,
    enabled: true,
    providerId: '11111111-1111-4111-8111-111111111111',
    modelName: 'gemini-embedding-001',
    dimensions: 1536,
  });
  expect(PUT).toHaveBeenCalledWith('/api/v1/agent/embedding-settings', {
    body: {
      operationId: 'op-embed-1',
      baseRevision: 1,
      enabled: true,
      providerId: '11111111-1111-4111-8111-111111111111',
      modelName: 'gemini-embedding-001',
      dimensions: 1536,
    },
  });

  await api.testEmbeddingSettings({
    providerId: '11111111-1111-4111-8111-111111111111',
    modelName: 'gemini-embedding-001',
    dimensions: null,
  });
  expect(POST).toHaveBeenCalledWith('/api/v1/agent/embedding-settings/test', {
    body: {
      providerId: '11111111-1111-4111-8111-111111111111',
      modelName: 'gemini-embedding-001',
      dimensions: null,
    },
  });
});

it('aborts compactConversation after the 105s timeout guard', async () => {
  vi.useFakeTimers();
  let capturedSignal: AbortSignal | undefined;
  const POST = vi.fn((_path: string, init: { signal?: AbortSignal }) => {
    capturedSignal = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
  });
  const api = createPersonalAgentApi(
    { POST } as unknown as ReturnType<typeof createBackendClient>,
    fetch,
    'http://local',
  );
  let failure: unknown;
  const pending = api.compactConversation('c', { operationId: 'op-timeout' }).catch(error => {
    failure = error;
  });
  try {
    await vi.advanceTimersByTimeAsync(104_999);
    expect(capturedSignal?.aborted).toBe(false);
    expect(failure).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    await pending;
    expect(capturedSignal?.aborted).toBe(true);
    expect(failure).toBeInstanceOf(DOMException);
  } finally {
    vi.useRealTimers();
  }
});

it.each([401, 403, 404])('throws BackendApiError instead of resync on fatal SSE status %i', async status => {
  const transport = vi.fn().mockResolvedValue(new Response(null, { status }));
  const api = createPersonalAgentApi({} as ReturnType<typeof createBackendClient>, transport, 'http://local');
  await expect(api.observe('c', 0, new AbortController().signal).next()).rejects.toSatisfy(
    error => error instanceof BackendApiError && error.status === status,
  );
});

it.each([false, true])('expires a silent observation while respecting heartbeats=%s', async heartbeat => {
  vi.useFakeTimers();
  let source!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      source = controller;
    },
    cancel,
  });
  const transport = vi.fn().mockResolvedValue(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  const api = createPersonalAgentApi({} as ReturnType<typeof createBackendClient>, transport, 'http://local');
  let failure: unknown;
  const pending = api
    .observe('c', 0, new AbortController().signal)
    .next()
    .catch(error => {
      failure = error;
    });
  try {
    if (heartbeat) {
      await vi.advanceTimersByTimeAsync(20000);
      source.enqueue(new TextEncoder().encode('event: heartbeat\ndata: {"sequence":0}\n\n'));
      await vi.advanceTimersByTimeAsync(20000);
      expect(cancel).not.toHaveBeenCalled();
      expect(failure).toBeUndefined();
      await vi.advanceTimersByTimeAsync(10001);
    } else await vi.advanceTimersByTimeAsync(30001);
    expect(failure).toBeInstanceOf(TaskResyncRequired);
    expect(cancel).toHaveBeenCalledOnce();
  } finally {
    try {
      source.close();
    } catch {
      /* The deadline already cancelled the stream. */
    }
    await pending;
    vi.useRealTimers();
  }
});

it('cancels a pending body read immediately when its owner aborts', async () => {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ cancel });
  const transport = vi.fn().mockResolvedValue(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  const controller = new AbortController();
  const api = createPersonalAgentApi({} as ReturnType<typeof createBackendClient>, transport, 'http://local');
  const pending = api
    .observe('c', 0, controller.signal)
    .next()
    .catch(error => error);
  await Promise.resolve();
  await Promise.resolve();
  controller.abort();
  await pending;
  expect(cancel).toHaveBeenCalledOnce();
});
