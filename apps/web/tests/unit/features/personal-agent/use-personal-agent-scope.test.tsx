import { BackendApiError } from '@dontskb/api-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  owner: 'first',
  snapshot: vi.fn(),
  backend: {},
  postMessage: vi.fn(),
  cancel: vi.fn(),
  queueAction: vi.fn(),
  fork: vi.fn(),
  compactConversation: vi.fn(),
  create: vi.fn(),
  observe: vi.fn<(_id: string, _after: number) => AsyncGenerator<any, void, unknown>>(async function* () {
    await new Promise(() => {});
  }),
  queryClient: { invalidateQueries: vi.fn(), cancelQueries: vi.fn(), setQueryData: vi.fn(), getQueryData: vi.fn() },
  queryOptions: [] as Array<{
    queryKey: unknown[];
    staleTime?: number;
    refetchOnWindowFocus?: boolean;
    refetchInterval?: number | false | ((query: { state: { data?: unknown } }) => number | false);
    refetchIntervalInBackground?: boolean;
  }>,
}));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => state.backend }));
vi.mock('../../../../src/features/auth/auth-client', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('../../../../src/features/auth/account-scope', () => ({ useAccountId: () => state.owner }));
vi.mock('../../../../src/platform/runtime', () => ({ getPlatform: () => ({ apiOrigin: 'https://example.test' }) }));
vi.mock('../../../../src/features/personal-agent/personal-agent-api', () => ({
  createPersonalAgentApi: () => ({
    snapshot: state.snapshot,
    create: state.create,
    postMessage: (...args: unknown[]) => state.postMessage(...args),
    cancel: (...args: unknown[]) => state.cancel(...args),
    queueAction: state.queueAction,
    fork: state.fork,
    compactConversation: state.compactConversation,
    listReferences: vi.fn(),
    observe: (id: string, after: number) => state.observe(id, after),
  }),
}));
vi.mock('../../../../src/features/personal-agent/skills/agent-skills-api', () => ({
  createAgentSkillsApi: () => ({}),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: (typeof state.queryOptions)[number]) => {
    state.queryOptions.push(options);
    return { refetch: vi.fn() };
  },
  useQueryClient: () => state.queryClient,
}));

import { usePersonalAgent } from '../../../../src/features/personal-agent/runtime/use-personal-agent';
import { TaskResyncRequired } from '../../../../src/features/personal-agent/runtime/task-stream';

beforeEach(() => {
  state.owner = 'first';
  state.snapshot.mockReset();
  state.cancel.mockReset();
  state.create.mockReset();
  state.fork.mockReset();
  state.compactConversation.mockReset();
  state.queueAction.mockReset();
  state.observe.mockReset();
  state.observe.mockImplementation(async function* () {
    await new Promise(() => {});
  });
  state.queryOptions.length = 0;
  localStorage.clear();
});

it('replays the original create after a late receipt arrives in a different conversation', async () => {
  state.snapshot.mockImplementation(async id => ({ conversation: { id }, sequence: 1, tasks: [] }));
  let resolveCreate!: (conversation: { id: string }) => void;
  state.create
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveCreate = resolve;
        }),
    )
    .mockResolvedValueOnce({ id: 'created' });
  const select = vi.fn();
  const handoff = vi.fn().mockReturnValue(true);
  const view = renderHook(({ id }: { id: string | undefined }) => usePersonalAgent(id, select), {
    initialProps: { id: undefined } as { id: string | undefined },
  });
  let pending!: Promise<unknown>;
  act(() => {
    pending = view.result.current.create(undefined, handoff);
  });
  view.rerender({ id: 'unrelated' });
  await act(async () => {
    resolveCreate({ id: 'created' });
    await pending;
  });
  expect(handoff).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();
  expect(view.result.current.hasPendingCreate()).toBe(true);

  view.rerender({ id: undefined });
  await act(async () => {
    await view.result.current.create(undefined, handoff);
  });
  expect(state.create.mock.calls[1]).toEqual(state.create.mock.calls[0]);
  expect(handoff).toHaveBeenCalledWith('created');
  expect(select).toHaveBeenCalledWith('created');
});

it('keeps the create intent when the local handoff cannot be saved', async () => {
  state.snapshot.mockImplementation(async id => ({ conversation: { id }, sequence: 1, tasks: [] }));
  state.create.mockResolvedValue({ id: 'created' });
  const select = vi.fn();
  const handoff = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  const view = renderHook(() => usePersonalAgent(undefined, select));
  await act(async () => {
    await view.result.current.create(undefined, handoff);
  });
  expect(select).not.toHaveBeenCalled();
  expect(view.result.current.hasPendingCreate()).toBe(true);
  await act(async () => {
    await view.result.current.create(undefined, handoff);
  });
  expect(state.create.mock.calls[1]).toEqual(state.create.mock.calls[0]);
  expect(select).toHaveBeenCalledWith('created');
});

it('omits the duplicate attached page when the selected target names an older revision', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  state.postMessage = vi.fn().mockResolvedValue({});
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.snapshot).not.toBeNull());
  const targetRef = { refType: 'document' as const, documentId: 'doc', revision: 1 };
  await act(async () => {
    await view.result.current.send('op', '改第一版', {
      targetRef,
      contexts: [
        { id: 'doc', title: '当前页', revision: 2 },
        { id: 'other', title: '另一篇', revision: 3 },
      ],
    });
  });
  expect(state.postMessage).toHaveBeenCalledWith(
    'c',
    expect.objectContaining({
      targetRef,
      contextRefs: [{ refType: 'document', documentId: 'other', revision: 3 }],
    }),
  );
});
it('explains an initial read failure without claiming a previously running connection', async () => {
  state.snapshot.mockRejectedValue(Error('offline'));
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.error).toBe('暂时无法读取对话。'));
  expect(view.result.current.snapshot).toBeNull();
});
it('never exposes the previous owner snapshot during a same-id account switch', async () => {
  state.snapshot
    .mockImplementationOnce(async () => ({ conversation: { id: 'c' }, sequence: 1, tasks: [] }))
    .mockImplementation(() => new Promise(() => {}));
  const observed: unknown[] = [];
  const view = renderHook(() => {
    const agent = usePersonalAgent('c');
    observed.push([agent.owner, agent.snapshot]);
    return agent;
  });
  await waitFor(() => expect(view.result.current.snapshot).not.toBeNull());
  state.owner = 'second';
  view.rerender();
  expect(observed.filter(([owner, snapshot]: any) => owner === 'second' && snapshot)).toHaveLength(0);
});
it('does not merge a previous owner snapshot into the new owner response', async () => {
  state.snapshot
    .mockImplementationOnce(async () => ({ conversation: { id: 'c' }, sequence: 10, tasks: [{ id: 'private' }] }))
    .mockImplementation(async () => ({ conversation: { id: 'c' }, sequence: 1, tasks: [] }));
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.snapshot?.tasks).toHaveLength(1));
  state.owner = 'second';
  view.rerender();
  await waitFor(() => expect(view.result.current.snapshot?.sequence).toBe(1));
  expect(view.result.current.snapshot?.tasks).toHaveLength(0);
});
it('ignores a late send error after switching owners', async () => {
  let reject!: (reason: Error) => void;
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  state.postMessage = vi.fn(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.snapshot).not.toBeNull());
  let sent!: Promise<unknown>;
  await act(async () => {
    sent = view.result.current.send('op', 'hello');
  });
  state.owner = 'second';
  view.rerender();
  await act(async () => {
    reject(Error('offline'));
    await sent;
  });
  expect(view.result.current.error).toBeNull();
});
it('ignores an old A action after A to B to A while a newer action is busy', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  let rejectOld!: (reason: Error) => void;
  let resolveNew!: () => void;
  state.postMessage = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectOld = reject;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          resolveNew = resolve;
        }),
    );
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.connected).toBe(true));
  let old!: Promise<unknown>;
  await act(async () => {
    old = view.result.current.send('old', 'one');
  });
  state.owner = 'second';
  view.rerender();
  state.owner = 'first';
  view.rerender();
  let newer!: Promise<unknown>;
  await act(async () => {
    newer = view.result.current.send('new', 'two');
  });
  await act(async () => {
    rejectOld(Error('offline'));
    await old;
  });
  expect(view.result.current.error).toBeNull();
  expect(view.result.current.busy).toBe(true);
  await act(async () => {
    resolveNew();
    await newer;
  });
});
it('masks connection, error and busy on the first render of another scope', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  state.cancel.mockRejectedValueOnce(Error('offline'));
  state.postMessage = vi.fn().mockImplementationOnce(() => new Promise(() => {}));
  const renders: Array<{ owner: string; error: string | null; busy: boolean; connected: boolean }> = [];
  const view = renderHook(() => {
    const a = usePersonalAgent('c');
    renders.push({ owner: a.owner!, error: a.error, busy: a.busy, connected: a.connected });
    return a;
  });
  await waitFor(() => expect(view.result.current.connected).toBe(true));
  await act(async () => {
    await view.result.current.cancel('t-1');
  });
  expect(view.result.current.error).not.toBeNull();
  await act(async () => {
    void view.result.current.send('second', 'two');
  });
  state.owner = 'second';
  view.rerender();
  expect(renders.find(value => value.owner === 'second')).toEqual({
    owner: 'second',
    error: null,
    busy: false,
    connected: false,
  });
});
it('masks an existing error on the first render after a conversation switch', async () => {
  state.snapshot.mockImplementation(async (id: string) => ({
    conversation: { id },
    sequence: 1,
    messages: [],
    tasks: [],
    references: [],
  }));
  state.cancel.mockRejectedValueOnce(Error('offline'));
  const renders: Array<{ id: string | null; error: string | null; connected: boolean }> = [];
  const view = renderHook(
    ({ id }) => {
      const a = usePersonalAgent(id);
      renders.push({ id: a.conversationId, error: a.error, connected: a.connected });
      return a;
    },
    { initialProps: { id: 'a' } },
  );
  await waitFor(() => expect(view.result.current.connected).toBe(true));
  await act(async () => {
    await view.result.current.cancel('t-1');
  });
  expect(view.result.current.error).not.toBeNull();
  view.rerender({ id: 'b' });
  expect(renders.find(value => value.id === 'b')).toEqual({ id: 'b', error: null, connected: false });
});
it('does not let an older same-scope action clear a newer action busy state', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  let firstDone!: () => void;
  let secondDone!: () => void;
  state.postMessage = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          firstDone = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          secondDone = resolve;
        }),
    );
  const view = renderHook(() => usePersonalAgent('c'));
  let first!: Promise<unknown>;
  let second!: Promise<unknown>;
  await act(async () => {
    first = view.result.current.send('a', 'one');
    second = view.result.current.send('b', 'two');
  });
  await act(async () => {
    firstDone();
    await first;
  });
  expect(view.result.current.busy).toBe(true);
  await act(async () => {
    secondDone();
    await second;
  });
  expect(view.result.current.busy).toBe(false);
});

it('keeps an unknown operation id when its original scope becomes current again', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  let reject!: (reason: Error) => void;
  state.postMessage = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    )
    .mockResolvedValueOnce(undefined);
  const view = renderHook(() => usePersonalAgent('c'));
  const task = { id: 'task', goalRevision: 1 };
  let first!: Promise<unknown>;
  await act(async () => {
    first = view.result.current.taskAction(task, 'resume');
  });
  state.owner = 'second';
  view.rerender();
  state.owner = 'first';
  view.rerender();
  await act(async () => {
    reject(Error('offline'));
    await first;
  });
  await act(async () => {
    await view.result.current.taskAction(task, 'resume');
  });
  expect(state.postMessage).toHaveBeenCalledTimes(2);
  expect(state.postMessage.mock.calls[0]![0]).toBe('c');
  expect(state.postMessage.mock.calls[1]![1]).toMatchObject({
    operationId: (state.postMessage.mock.calls[0]![1] as { operationId: string }).operationId,
    action: 'resume',
    targetTaskId: 'task',
    expectedGoalRevision: 1,
  });
});

it('keeps a pending action busy when observation reconnects in the same scope', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  let finish!: () => void;
  state.postMessage = vi.fn(
    () =>
      new Promise<void>(resolve => {
        finish = resolve;
      }),
  );
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.connected).toBe(true));
  let sending!: Promise<unknown>;
  await act(async () => {
    sending = view.result.current.send('same-operation', 'pending');
  });
  expect(view.result.current.busy).toBe(true);
  const reads = state.snapshot.mock.calls.length;
  await act(async () => {
    view.result.current.retry();
  });
  await waitFor(() => expect(state.snapshot.mock.calls.length).toBeGreaterThan(reads));
  expect(view.result.current.busy).toBe(true);
  await act(async () => {
    finish();
    await sending;
  });
  expect(view.result.current.busy).toBe(false);
});
it('returns a structured model-unavailable rejection without setting top-level stream error', async () => {
  const { BackendApiError } = await import('@dontskb/api-client');
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  state.postMessage = vi.fn().mockRejectedValue(new BackendApiError(503, 'agent_model_unavailable', 'unavailable'));
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.snapshot).not.toBeNull());
  let result: unknown;
  await act(async () => {
    result = await view.result.current.send('op', '保留输入');
  });
  expect(result).toEqual({
    ok: false,
    status: 'rejected',
    reason: '模型服务暂不可用，请先检查模型配置',
    code: 'agent_model_unavailable',
    actionHint: 'model_settings',
  });
  expect(view.result.current.error).toBeNull();
});

it('isolates capture selection from the global and other card conversations', async () => {
  const globalKey = JSON.stringify(['dontskb:personal-agent-selected:v1', 'https://example.test', 'first']);
  const cardAKey = JSON.stringify(['dontskb:personal-agent-selected:v1', 'https://example.test', 'first', 'capture:a']);
  localStorage.setItem(globalKey, 'global-conversation');
  localStorage.setItem(cardAKey, 'card-a-conversation');
  state.snapshot.mockImplementation(async (id: string) => ({ conversation: { id }, sequence: 1, tasks: [] }));
  const view = renderHook(({ context }) => usePersonalAgent(undefined, undefined, context), {
    initialProps: { context: 'capture:a' },
  });
  await waitFor(() => expect(view.result.current.conversationId).toBe('card-a-conversation'));
  view.rerender({ context: 'capture:b' });
  expect(view.result.current.conversationId).toBeNull();
  expect(view.result.current.snapshot).toBeNull();
  await waitFor(() => expect(view.result.current.selectionReady).toBe(true));
  expect(localStorage.getItem(globalKey)).toBe('global-conversation');
});

it('disables idle polling for conversation model and converges conversation list polling to active tasks only', async () => {
  state.snapshot.mockResolvedValue({
    conversation: { id: 'c' },
    sequence: 1,
    tasks: [{ id: 'done', status: 'completed' }],
  });
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.snapshot).not.toBeNull());

  const modelOptions = [...state.queryOptions].reverse().find(opt => opt.queryKey.includes('conversation-model'));
  expect(modelOptions?.refetchInterval).toBe(false);
  expect(modelOptions?.refetchIntervalInBackground).toBe(false);
  expect(modelOptions?.refetchOnWindowFocus).toBe(true);
  expect(modelOptions?.staleTime).toBeGreaterThan(0);

  const listOptions = [...state.queryOptions].reverse().find(opt => opt.queryKey.includes('conversations'));
  expect(listOptions?.refetchIntervalInBackground).toBe(false);
  expect(listOptions?.refetchOnWindowFocus).toBe(true);
  expect(listOptions?.staleTime).toBeGreaterThan(0);
  expect(typeof listOptions?.refetchInterval).toBe('function');
  const intervalFn = listOptions?.refetchInterval as (query: { state: { data?: unknown } }) => number | false;
  expect(intervalFn({ state: { data: [{ id: 'c', attention: [] }] } })).toBe(false);
  expect(intervalFn({ state: { data: [{ id: 'c', attention: [{ kind: 'task', status: 'running' }] }] } })).toBe(15000);

  const firstCancel = view.result.current.cancel;
  const firstAction = view.result.current.taskAction;
  const firstPendingEdit = view.result.current.pendingEdit;
  const firstRefresh = view.result.current.refreshAfterWrite;

  state.snapshot.mockResolvedValue({
    conversation: { id: 'c' },
    sequence: 2,
    tasks: [{ id: 'running-task', status: 'running' }],
  });
  await act(async () => {
    view.result.current.retry();
  });
  await waitFor(() => expect(view.result.current.snapshot?.sequence).toBe(2));

  const activeListOptions = [...state.queryOptions].reverse().find(opt => opt.queryKey.includes('conversations'));
  const activeIntervalFn = activeListOptions?.refetchInterval as (query: {
    state: { data?: unknown };
  }) => number | false;
  expect(activeIntervalFn({ state: { data: [{ id: 'c', attention: [] }] } })).toBe(15000);

  expect(view.result.current.cancel).toBe(firstCancel);
  expect(view.result.current.taskAction).toBe(firstAction);
  expect(view.result.current.pendingEdit).toBe(firstPendingEdit);
  expect(view.result.current.refreshAfterWrite).toBe(firstRefresh);
});

it('syncs scopeGeneration when selectionContext changes while conversationId stays null', async () => {
  const renders: Array<{ ctx: string; busy: boolean }> = [];
  const view = renderHook(
    ({ ctx }: { ctx: string }) => {
      const a = usePersonalAgent(undefined, undefined, ctx);
      renders.push({ ctx, busy: a.busy });
      return a;
    },
    { initialProps: { ctx: 'capture:one' } },
  );
  await waitFor(() => expect(view.result.current.selectionReady).toBe(true));
  view.rerender({ ctx: 'capture:two' });
  await waitFor(() => expect(renders.at(-1)?.ctx).toBe('capture:two'));
  expect(view.result.current.error).toBeNull();
  expect(view.result.current.busy).toBe(false);
});

it('keeps the exact request across an uncertain retry even if the model selection revision changes', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  state.postMessage = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce({});
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.snapshot).not.toBeNull());
  await act(async () => {
    expect(await view.result.current.send('same-op', 'same', { expectedSelectionRevision: 2 })).toEqual({
      ok: false,
      status: 'unconfirmed',
      reason: '网络连接中断，未能确认是否送达',
    });
  });
  await act(async () => {
    expect(await view.result.current.send('same-op', 'same', { expectedSelectionRevision: 3 })).toEqual({ ok: true });
  });
  expect(state.postMessage.mock.calls[1]![1]).toEqual(state.postMessage.mock.calls[0]![1]);
  expect(state.postMessage.mock.calls[1]![1]).toMatchObject({ expectedSelectionRevision: 2 });
});

it('merges an acknowledged user message without reconnecting or advancing the stream cursor', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  const message = {
    id: 'message',
    operationId: 'op',
    conversationId: 'c',
    role: 'user',
    kind: 'user_input',
    content: 'hello',
    references: [],
    createdAt: '2026-01-01T00:00:00Z',
  };
  state.postMessage = vi.fn().mockResolvedValue({ resolution: 'task_created', sequence: 2, userMessage: message });
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.connected).toBe(true));
  const snapshotReads = state.snapshot.mock.calls.length;
  await act(async () => {
    expect(await view.result.current.send('op', 'hello')).toEqual({ ok: true });
  });
  expect(view.result.current.snapshot?.messages).toEqual([message]);
  expect(view.result.current.snapshot?.sequence).toBe(1);
  expect(state.snapshot).toHaveBeenCalledTimes(snapshotReads);
});

it('rotates clean SSE streams from the updated sequence without refetching full snapshot', async () => {
  vi.useFakeTimers();
  try {
    state.snapshot.mockResolvedValue({
      conversation: { id: 'c' },
      sequence: 1,
      messages: [],
      tasks: [],
      references: [],
    });
    const cursors: number[] = [];
    state.observe
      .mockImplementationOnce(async function* (_id: string, after: number) {
        cursors.push(after);
        yield {
          schemaVersion: 2,
          eventId: 'e-2',
          conversationId: 'c',
          taskId: 't-1',
          sequence: 2,
          occurredAt: '2026-11-28T00:00:00Z',
          kind: 'message',
          payload: {
            message: {
              id: 'm-1',
              conversationId: 'c',
              role: 'user',
              kind: 'user_input',
              content: 'hello',
              references: [],
              createdAt: '2026-11-28T00:00:00Z',
            },
          },
        };
      })
      .mockImplementationOnce(async function* (_id: string, after: number) {
        cursors.push(after);
        throw new TaskResyncRequired();
      })
      .mockImplementation(async function* (_id: string, after: number) {
        cursors.push(after);
        await new Promise(() => {});
      });

    const view = renderHook(() => usePersonalAgent('c'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(state.snapshot).toHaveBeenCalledTimes(1);
    expect(cursors).toEqual([1]);
    expect(view.result.current.connected).toBe(true);

    // Advance past the 250ms clean rotation pause; should reconnect observe(after=2) without a second snapshot call.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(state.snapshot).toHaveBeenCalledTimes(1);
    expect(cursors).toEqual([1, 2]);
    expect(view.result.current.connected).toBe(false);

    // Advance past the first error backoff (2000ms); TaskResyncRequired must refetch snapshot and resume observe.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(state.snapshot).toHaveBeenCalledTimes(2);
    expect(cursors).toEqual([1, 2, 1]);
    expect(view.result.current.connected).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it('replays the same queued action after a transport failure even if both observed revisions changed', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, messages: [], tasks: [], references: [] });
  state.queueAction
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new BackendApiError(409, 'operation_conflict', '冲突'));
  const source = { id: 'queued', goalRevision: 2 };
  const target = { id: 'active', goalRevision: 3 };
  const first = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(first.result.current.snapshot).not.toBeNull());
  await act(async () => {
    expect(await first.result.current.taskQueueAction(source, 'apply', target)).toBe('unknown');
  });
  const intent = first.result.current.pendingQueueAction(source.id);
  expect(intent).toEqual({
    action: 'apply',
    operationId: expect.any(String),
    goalRevision: 2,
    targetTaskId: 'active',
    targetGoalRevision: 3,
  });
  first.unmount();
  const second = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(second.result.current.snapshot).not.toBeNull());
  await act(async () => {
    expect(await second.result.current.taskQueueAction({ ...source, goalRevision: 4 }, 'withdraw')).toBe('unknown');
    expect(
      await second.result.current.taskQueueAction({ ...source, goalRevision: 4 }, 'apply', {
        ...target,
        goalRevision: 5,
      }),
    ).toBe('rejected');
  });
  expect(state.queueAction.mock.calls).toEqual([
    [source.id, intent],
    [source.id, intent],
  ]);
  expect(second.result.current.pendingQueueAction(source.id)).toBeNull();
});

it('reuses a fork request after a lost reply and ignores late navigation away from its source', async () => {
  state.snapshot.mockImplementation(async id => ({ conversation: { id }, tasks: [], messages: [], sequence: 1 }));
  const select = vi.fn();
  const anchor = { kind: 'task_answer' as const, id: 't', goalRevision: 2 };
  const mount = () => renderHook(({ id }) => usePersonalAgent(id, select), { initialProps: { id: 'source' } });
  const first = mount();
  await waitFor(() => expect(first.result.current.connected).toBe(true));
  state.fork.mockRejectedValueOnce(Error('network interrupted'));
  await act(async () => {
    await expect(first.result.current.fork(anchor)).rejects.toThrow();
  });
  expect(select).not.toHaveBeenCalled();
  const request = state.fork.mock.calls[0]!;
  expect(request).toEqual(['source', { operationId: expect.stringMatching(/^[0-9a-f-]{36}$/), anchor }]);
  first.unmount();

  const retry = mount();
  await waitFor(() => expect(retry.result.current.connected).toBe(true));
  let acknowledge!: (value: { id: string }) => void;
  state.fork.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        acknowledge = resolve;
      }),
  );
  let response!: Promise<void>;
  act(() => {
    response = retry.result.current.fork(anchor);
    void retry.result.current.fork(anchor);
  });
  expect(state.fork.mock.calls).toEqual([request, request]);
  retry.rerender({ id: 'elsewhere' });
  await act(async () => {
    acknowledge({ id: 'branch' });
    await response;
  });
  expect(select).not.toHaveBeenCalled();
  retry.rerender({ id: 'source' });
  state.fork.mockResolvedValueOnce({ id: 'branch' });
  await act(async () => retry.result.current.fork(anchor));
  expect(state.fork.mock.calls[2]).toEqual(request);
  expect(select).toHaveBeenCalledWith('branch');
  expect(state.queryClient.invalidateQueries).toHaveBeenCalled();
});

it('keeps a successful fork locked while a controlled route is still committing its navigation', async () => {
  state.snapshot.mockImplementation(async id => ({ conversation: { id }, tasks: [], messages: [], sequence: 1 }));
  state.fork.mockResolvedValue({ id: 'branch' });
  const select = vi.fn();
  const view = renderHook(({ id }) => usePersonalAgent(id, select), { initialProps: { id: 'source' } });
  await waitFor(() => expect(view.result.current.connected).toBe(true));
  const anchor = { kind: 'message' as const, id: 'message' };
  await act(async () => view.result.current.fork(anchor));
  expect(select).toHaveBeenCalledWith('branch');
  await act(async () => view.result.current.fork(anchor));
  expect(state.fork).toHaveBeenCalledTimes(1);
  view.rerender({ id: 'branch' });
  expect(view.result.current.forking).toBe(false);
});

it('refreshes snapshot.contextUsage immediately after compactConversation succeeds', async () => {
  const beforeUsage = {
    usedTokens: 82_000,
    meterMaxTokens: 100_000,
    hardWindowTokens: 128_000,
    triggerTokens: 80_000,
    reservedOutputTokens: 8_000,
    windowSource: 'configured',
    estimationMode: 'exact',
    historyTurns: 6,
    historyOmitted: 1,
    compactableTurns: 6,
    canCompact: true,
    compactDisabledReason: null,
    breakdown: { systemAndTools: 8_000, compactionSummary: 0, history: 74_000, workingSet: 0, currentTask: 0 },
    lastCompaction: null,
  };
  const afterUsage = {
    ...beforeUsage,
    usedTokens: 16_000,
    historyTurns: 0,
    historyOmitted: 0,
    compactableTurns: 0,
    canCompact: false,
    compactDisabledReason: '距上次压缩后暂无新的已完成对话',
    breakdown: { systemAndTools: 8_000, compactionSummary: 8_000, history: 0, workingSet: 0, currentTask: 0 },
  };
  state.snapshot
    .mockResolvedValueOnce({
      conversation: { id: 'conv-compact' },
      tasks: [],
      messages: [],
      sequence: 4,
      contextUsage: beforeUsage,
    })
    .mockResolvedValueOnce({
      conversation: { id: 'conv-compact' },
      tasks: [],
      messages: [],
      sequence: 5,
      contextUsage: afterUsage,
    });
  state.compactConversation.mockResolvedValueOnce({
    id: 'comp-9',
    conversationId: 'conv-compact',
    messageId: 'msg-comp-9',
    compactedTurns: 6,
    sourceChars: 24_000,
    summaryChars: 900,
    instruction: '保留关键接口',
    summary: '## 摘要',
    createdAt: '2026-12-04T12:00:00Z',
    sequence: 5,
  });

  const view = renderHook(() => usePersonalAgent('conv-compact'));
  await waitFor(() => expect(view.result.current.snapshot?.contextUsage?.usedTokens).toBe(82_000));

  await act(async () => {
    await view.result.current.compactConversation('保留关键接口');
  });

  await waitFor(() => expect(view.result.current.snapshot?.contextUsage?.usedTokens).toBe(16_000));
  expect(view.result.current.snapshot?.contextUsage?.canCompact).toBe(false);
  expect(state.snapshot).toHaveBeenCalledTimes(2);
});

it.each([401, 403, 404])('stops SSE reconnect loop immediately on fatal HTTP %i', async status => {
  state.snapshot.mockResolvedValue({
    conversation: { id: 'fatal-conv' },
    tasks: [],
    messages: [],
    sequence: 1,
  });
  state.observe.mockImplementation(async function* () {
    throw new BackendApiError(status, 'sse_fatal', `fatal ${status}`);
  });

  const view = renderHook(() => usePersonalAgent('fatal-conv'));
  await waitFor(() => expect(view.result.current.error).not.toBeNull());
  expect(view.result.current.connected).toBe(false);
  // Give a brief microtask/timer window to verify it does NOT retry endlessly.
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(state.observe).toHaveBeenCalledTimes(1);
});

it('syncs approvalMode and invalidates conversation list when approval_mode_changed arrives over SSE', async () => {
  state.queryClient.invalidateQueries.mockClear();
  state.snapshot.mockResolvedValue({
    conversation: {
      id: 'mode-conv',
      title: '模式同步',
      approvalMode: 'ask',
      sequence: 2,
      updatedAt: '2026-12-04T10:00:00Z',
    },
    tasks: [],
    messages: [],
    sequence: 2,
  });
  state.observe.mockImplementationOnce(async function* () {
    yield {
      schemaVersion: 2,
      eventId: 'ev-mode-1',
      conversationId: 'mode-conv',
      taskId: null,
      sequence: 3,
      occurredAt: '2026-12-04T10:01:00Z',
      kind: 'approval_mode_changed',
      payload: { approvalMode: 'bypass' },
    };
    await new Promise(() => {});
  });

  const view = renderHook(() => usePersonalAgent('mode-conv'));
  await waitFor(() => expect(view.result.current.conversation?.approvalMode).toBe('bypass'));
  expect(view.result.current.approvalMode).toBe('bypass');
  expect(state.queryClient.invalidateQueries).toHaveBeenCalled();
});

it('updates conversation title and list cache immediately on title_changed SSE without full refetch', async () => {
  state.queryClient.invalidateQueries.mockClear();
  state.queryClient.setQueryData.mockClear();
  state.snapshot.mockResolvedValue({
    conversation: {
      id: 'title-conv',
      title: '新对话',
      sequence: 2,
      updatedAt: '2026-12-07T10:00:00Z',
    },
    tasks: [],
    messages: [],
    sequence: 2,
  });
  state.observe.mockImplementationOnce(async function* () {
    yield {
      schemaVersion: 2,
      eventId: 'ev-title-1',
      conversationId: 'title-conv',
      taskId: null,
      sequence: 3,
      occurredAt: '2026-12-07T10:01:00Z',
      kind: 'title_changed',
      payload: { title: '季度复盘与行动项' },
    };
    await new Promise(() => {});
  });

  const view = renderHook(() => usePersonalAgent('title-conv'));
  await waitFor(() => expect(view.result.current.conversation?.title).toBe('季度复盘与行动项'));
  expect(state.queryClient.setQueryData).toHaveBeenCalledTimes(1);
  const updater = state.queryClient.setQueryData.mock.calls[0]?.[1] as (
    prev: Array<{ id: string; title: string; sequence: number; updatedAt: string }> | undefined,
  ) => Array<{ id: string; title: string; sequence: number; updatedAt: string }> | undefined;
  const updatedList = updater([
    { id: 'title-conv', title: '新对话', sequence: 2, updatedAt: '2026-12-07T10:00:00Z' },
    { id: 'other-conv', title: '其他对话', sequence: 1, updatedAt: '2026-12-07T09:00:00Z' },
  ]);
  expect(updatedList).toEqual([
    { id: 'title-conv', title: '季度复盘与行动项', sequence: 3, updatedAt: '2026-12-07T10:01:00Z' },
    { id: 'other-conv', title: '其他对话', sequence: 1, updatedAt: '2026-12-07T09:00:00Z' },
  ]);
  expect(state.queryClient.invalidateQueries).not.toHaveBeenCalled();
});

it('sends expectedApprovalMode=bypass on the first message immediately after creating a bypass conversation', async () => {
  state.create.mockResolvedValueOnce({
    id: 'new-bypass-conv',
    title: '新对话',
    approvalMode: 'bypass',
    sequence: 0,
    updatedAt: '2026-12-08T02:00:00Z',
  });
  state.postMessage.mockResolvedValueOnce({
    action: 'new_task',
    message: { id: 'm1', role: 'user', content: 'hi', operationId: 'op-1' },
    task: { id: 't1', status: 'queued', goalRevision: 1 },
  });
  let cachedList: Array<{ id: string; approvalMode?: string }> | undefined;
  state.queryClient.setQueryData.mockImplementation((_key: unknown, updater: unknown) => {
    cachedList =
      typeof updater === 'function'
        ? (updater as (prev: typeof cachedList) => typeof cachedList)(cachedList)
        : (updater as typeof cachedList);
    return cachedList;
  });
  state.queryClient.getQueryData.mockImplementation(() => cachedList);

  const select = vi.fn();
  const view = renderHook(() => usePersonalAgent(undefined, select));
  await act(async () => {
    const createdId = await view.result.current.create(undefined, () => true, 'bypass');
    expect(createdId).toBe('new-bypass-conv');
    // Immediately send using the pre-rerender hook closure (conversationId is still null in closure).
    const res = await view.result.current.send('op-1', '对比 DeepSeek 和 MiniMax', undefined, createdId);
    expect(res.ok).toBe(true);
  });

  expect(state.postMessage).toHaveBeenCalledWith(
    'new-bypass-conv',
    expect.objectContaining({
      operationId: 'op-1',
      expectedApprovalMode: 'bypass',
    }),
  );
  state.queryClient.setQueryData.mockReset();
  state.queryClient.getQueryData.mockReset();
});
