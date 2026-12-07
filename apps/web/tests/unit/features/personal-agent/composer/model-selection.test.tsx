import { BackendApiError } from '@dontskb/api-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  owner: 'owner-a',
  selectionCleared: false,
  unbound: false,
  backend: {},
  select: vi.fn(),
  updateReasoningEffort: vi.fn(),
  create: vi.fn(),
  postMessage: vi.fn(),
  snapshot: vi.fn(),
  readModel: vi.fn(),
  getQueryData: vi.fn(),
  cancelQueries: vi.fn(),
  invalidateQueries: vi.fn(),
  modelQuery: null as null | ((context: { signal: AbortSignal }) => Promise<unknown>),
  setQueryData: vi.fn(),
}));
vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => state.backend }));
vi.mock('../../../../../src/features/auth/auth-client', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('../../../../../src/features/auth/account-scope', () => ({ useAccountId: () => state.owner }));
vi.mock('../../../../../src/platform/runtime', () => ({ getPlatform: () => ({ apiOrigin: 'https://example.test' }) }));
vi.mock('../../../../../src/features/personal-agent/personal-agent-api', () => ({
  createPersonalAgentApi: () => ({
    snapshot: state.snapshot,
    create: state.create,
    postMessage: state.postMessage,
    selectConversationModel: state.select,
    updateReasoningEffort: state.updateReasoningEffort,
    conversationModel: state.readModel,
    observe: async function* () {
      await new Promise(() => {});
    },
  }),
}));
vi.mock('../../../../../src/features/personal-agent/skills/agent-skills-api', () => ({
  createAgentSkillsApi: () => ({}),
}));
vi.mock('../../../../../src/features/settings/model-profiles-api', () => ({ createModelProfilesApi: () => ({}) }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (input: { queryKey: unknown[]; queryFn?: (context: { signal: AbortSignal }) => Promise<unknown> }) =>
    input.queryKey.includes('model-catalog')
      ? {
          refetch: vi.fn(),
          data: {
            revision: 5,
            items: [
              { id: 'a', name: '模型 A', enabled: true, archived: false, revision: 2, configurationVersionId: 'va' },
              { id: 'b', name: '模型 B', enabled: true, archived: false, revision: 2, configurationVersionId: 'vb' },
            ],
          },
        }
      : input.queryKey.includes('conversation-model')
        ? ((state.modelQuery = input.queryFn ?? null),
          {
            refetch: vi.fn(),
            data: state.unbound
              ? null
              : {
                  revision: 3,
                  selection: state.selectionCleared
                    ? null
                    : {
                        source: 'personal',
                        profileId: 'a',
                        expectedModelVersion: 'va',
                        expectedRevision: 2,
                        catalogRevision: 5,
                      },
                },
          })
        : {},
  useQueryClient: () => state,
}));

import { usePersonalAgent } from '../../../../../src/features/personal-agent/runtime/use-personal-agent';

beforeEach(() => {
  localStorage.clear();
  state.owner = 'owner-a';
  state.selectionCleared = false;
  state.unbound = false;
  state.readModel.mockReset();
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, messages: [], references: [], sequence: 1, tasks: [] });
  state.select.mockReset();
  state.updateReasoningEffort.mockReset();
  state.create.mockReset();
  state.postMessage.mockReset();
  state.setQueryData.mockReset();
  state.getQueryData.mockReset();
});
it('preserves the original choice operation across a lost response and retries it', async () => {
  state.select
    .mockRejectedValueOnce(Error('offline'))
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
  const view = renderHook(() => usePersonalAgent('c'));
  await act(async () => {
    await view.result.current.chooseModel('b');
  });
  const first = state.select.mock.calls[0]![1];
  expect(view.result.current.pendingModel?.operationId).toBe(first.operationId);
  await act(async () => {
    await view.result.current.retryModel();
  });
  expect(state.select.mock.calls[1]![1]).toEqual(first);
  expect(state.select.mock.calls[2]![1]).toEqual(first);
  expect(view.result.current.pendingModel).toBeUndefined();
});
it('automatically confirms a lost choice receipt with exactly the same operation', async () => {
  state.select.mockRejectedValueOnce(Error('lost response')).mockResolvedValueOnce({
    revision: 4,
    selection: { source: 'personal', profileId: 'b' },
  });
  const view = renderHook(() => usePersonalAgent('c'));
  await act(async () => {
    await view.result.current.chooseModel('b');
  });
  expect(state.select).toHaveBeenCalledTimes(2);
  expect(state.select.mock.calls[1]![1]).toEqual(state.select.mock.calls[0]![1]);
  expect(view.result.current.pendingModel).toBeUndefined();
  expect(view.result.current.modelError).toBeNull();
});
it('reconciles a restored choice automatically without minting another operation', async () => {
  const body = {
    operationId: crypto.randomUUID(),
    baseSelectionRevision: 3,
    selection: {
      source: 'personal',
      profileId: 'b',
      expectedRevision: 2,
      expectedModelVersion: 'vb',
      catalogRevision: 5,
    },
  };
  const key = JSON.stringify(['dontskb:conversation-model-intent:v1', 'https://example.test', 'owner-a', 'c']);
  localStorage.setItem(`${key}:${body.operationId}`, JSON.stringify({ body }));
  state.select.mockResolvedValueOnce({ revision: 4, selection: body.selection });
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.pendingModel).toBeUndefined());
  expect(state.select).toHaveBeenCalledExactlyOnceWith('c', body);
});
it('reconciles a failed choice when returning to its conversation instead of remaining busy', async () => {
  state.select
    .mockRejectedValueOnce(Error('offline'))
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
  let conversation = 'c';
  const view = renderHook(() => usePersonalAgent(conversation));
  await act(async () => {
    await view.result.current.chooseModel('b');
  });
  const original = state.select.mock.calls[0]![1];
  expect(view.result.current.pendingModel).toBeDefined();
  conversation = 'other';
  view.rerender();
  conversation = 'c';
  view.rerender();
  await waitFor(() => expect(view.result.current.pendingModel).toBeUndefined());
  expect(state.select.mock.calls[2]).toEqual(['c', original]);
  expect(view.result.current.modelBusy).toBe(false);
  expect(view.result.current.modelError).toBeNull();
});
it('does not send overlapping model selections in the same event tick', async () => {
  let finish!: (value: unknown) => void;
  state.select.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  const view = renderHook(() => usePersonalAgent('c'));
  let first!: Promise<unknown>;
  await act(async () => {
    first = view.result.current.chooseModel('b');
    await view.result.current.chooseModel('b');
  });
  expect(state.select).toHaveBeenCalledOnce();
  await act(async () => {
    finish({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
    await first;
  });
});
it('orders rapid model switches around a message and pins its selection revision', async () => {
  const received: string[] = [];
  let confirmSwitch!: () => void;
  let acknowledgeMessage!: () => void;
  state.select.mockImplementation(async (_id, body) => {
    received.push(body.selection.profileId);
    if (body.selection.profileId === 'b')
      await new Promise<void>(resolve => {
        confirmSwitch = resolve;
      });
    return { revision: body.baseSelectionRevision + 1, selection: body.selection };
  });
  state.postMessage.mockImplementation(async (_id, body) => {
    received.push('message:' + body.expectedSelectionRevision);
    await new Promise<void>(resolve => {
      acknowledgeMessage = resolve;
    });
  });
  const view = renderHook(() => usePersonalAgent('c'));
  let first!: Promise<unknown>;
  let send!: Promise<unknown>;
  let last!: Promise<unknown>;
  act(() => {
    first = view.result.current.chooseModel('b');
    send = view.result.current.send('op', '问题');
    last = view.result.current.chooseModel('a');
  });
  expect(view.result.current.switchingModel?.selection?.profileId).toBe('a');
  expect(received).toEqual(['b']);
  await act(async () => {
    confirmSwitch();
    await first;
  });
  expect(received).toEqual(['b', 'message:4']);
  await act(async () => {
    acknowledgeMessage();
    await Promise.all([send, last]);
  });
  expect(received).toEqual(['b', 'message:4', 'a']);
  expect(state.select.mock.calls[1]?.[1].baseSelectionRevision).toBe(4);
});

it.each([1, 2])(
  'refreshes a default binding after enqueue without overriding a later model switch (revision %s)',
  async revision => {
    state.unbound = true;
    const binding = { revision, selection: { source: 'personal', profileId: revision === 1 ? 'a' : 'b' } };
    state.readModel.mockResolvedValue(binding);
    state.setQueryData.mockImplementation((_key, update) => state.getQueryData.mockReturnValue(update(null)));
    state.postMessage.mockResolvedValueOnce({ resolution: 'task_created' });
    state.postMessage.mockImplementationOnce(async (_id, body) => {
      if (body.expectedSelectionRevision !== revision) {
        throw new BackendApiError(409, 'revision_conflict', '模型已切换');
      }
      return { resolution: 'task_created' };
    });
    const view = renderHook(() => usePersonalAgent('c'));
    await act(async () => {
      const first = view.result.current.send('first-op', '第一条', { expectedSelectionRevision: 0 });
      const second = view.result.current.send('second-op', '第二条', { expectedSelectionRevision: 0 });
      const [firstOutcome, secondOutcome] = await Promise.all([first, second]);
      expect(firstOutcome).toEqual({ ok: true });
      expect(secondOutcome).toEqual(
        revision === 1
          ? { ok: true }
          : {
              ok: false,
              status: 'rejected',
              reason: '模型或会话配置已变化，请确认后再发',
              code: 'revision_conflict',
            },
      );
    });
    expect(state.readModel).toHaveBeenCalledWith('c');
    expect(state.setQueryData).toHaveBeenCalled();
    expect(state.postMessage.mock.calls.map(([, body]) => body.expectedSelectionRevision)).toEqual([
      0,
      revision === 1 ? 1 : 0,
    ]);
  },
);

it('queues against the confirmed default revision even when the model read fails', async () => {
  state.unbound = true;
  state.readModel.mockRejectedValueOnce(Error('offline'));
  state.postMessage.mockResolvedValue({ resolution: 'task_created' });
  const view = renderHook(() => usePersonalAgent('c'));
  await act(async () => {
    const first = view.result.current.send('first-op', '第一条', { expectedSelectionRevision: 0 });
    const second = view.result.current.send('second-op', '第二条', { expectedSelectionRevision: 0 });
    expect(await Promise.all([first, second])).toEqual([{ ok: true }, { ok: true }]);
  });
  expect(state.readModel).toHaveBeenCalledOnce();
  expect(state.setQueryData).not.toHaveBeenCalled();
  expect(state.postMessage.mock.calls[1]![1]).toMatchObject({
    operationId: 'second-op',
    expectedSelectionRevision: 1,
  });
});

it('does not apply a late choice response after changing owners', async () => {
  let finish!: (value: unknown) => void;
  state.select.mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  const view = renderHook(() => usePersonalAgent('c'));
  let pending!: Promise<unknown>;
  await act(async () => {
    pending = view.result.current.chooseModel('b');
  });
  state.owner = 'owner-b';
  view.rerender();
  await act(async () => {
    finish({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
    await pending;
  });
  expect(state.setQueryData).not.toHaveBeenCalled();
  expect(view.result.current.pendingModel).toBeUndefined();
});

it('does not let a late model read replace a newer confirmed revision', async () => {
  let finish!: (value: unknown) => void;
  state.readModel.mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  state.getQueryData.mockReturnValue({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
  renderHook(() => usePersonalAgent('c'));
  const pending = state.modelQuery!({ signal: new AbortController().signal });
  finish({
    revision: 3,
    selection: {
      source: 'personal',
      profileId: 'b',
      expectedModelVersion: 'vb',
      expectedRevision: 2,
      catalogRevision: 5,
    },
  });
  expect(await pending).toEqual({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
});

it('retries an unknown new conversation with its original atomic model selection', async () => {
  state.create.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce({ id: 'new-conversation' });
  const selection = {
    source: 'personal' as const,
    profileId: 'b',
    expectedModelVersion: 'vb',
    expectedRevision: 2,
    catalogRevision: 5,
  };
  const view = renderHook(() => usePersonalAgent());
  await act(async () => {
    await view.result.current.create(selection, () => true);
  });
  const first = state.create.mock.calls[0]!;
  expect(view.result.current.pendingCreate?.initialModelSelection).toEqual(selection);
  await act(async () => {
    await view.result.current.create(undefined, () => true);
  });
  expect(state.create.mock.calls[1]).toEqual(first);
});
it('keeps an in-flight model choice busy across a same-scope reconnect', async () => {
  let finish!: (value: unknown) => void;
  state.select.mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  const view = renderHook(() => usePersonalAgent('c'));
  let pending!: Promise<unknown>;
  await act(async () => {
    pending = view.result.current.chooseModel('b');
  });
  expect(view.result.current.modelBusy).toBe(true);
  act(() => view.result.current.retry());
  expect(view.result.current.modelBusy).toBe(true);
  await act(async () => {
    finish({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
    await pending;
  });
});
it('does not expose the previous owner model busy or error on the first render', async () => {
  state.select.mockRejectedValueOnce(Error('offline'));
  const seen: Array<[string, boolean, string | null]> = [];
  const view = renderHook(() => {
    const result = usePersonalAgent('c');
    seen.push([result.owner!, result.modelBusy, result.modelError]);
    return result;
  });
  await act(async () => {
    await view.result.current.chooseModel('b');
  });
  expect(view.result.current.modelError).not.toBeNull();
  state.owner = 'owner-b';
  view.rerender();
  expect(seen.filter(([owner, busy, error]) => owner === 'owner-b' && (busy || error))).toHaveLength(0);
});
it('hides the prior owner model busy on the first new-owner render', async () => {
  let finish!: (value: unknown) => void;
  state.select.mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  const seen: Array<[string, boolean]> = [];
  const view = renderHook(() => {
    const result = usePersonalAgent('c');
    seen.push([result.owner!, result.modelBusy]);
    return result;
  });
  let pending!: Promise<unknown>;
  await act(async () => {
    pending = view.result.current.chooseModel('b');
  });
  expect(view.result.current.modelBusy).toBe(true);
  state.owner = 'owner-b';
  view.rerender();
  expect(seen.filter(([owner, busy]) => owner === 'owner-b' && busy)).toHaveLength(0);
  await act(async () => {
    finish({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
    await pending;
  });
});
it.each([
  [409, 'revision_conflict'],
  [503, 'agent_model_unavailable'],
])('releases an initial choice rejected with %s/%s so another model can be selected', async (status, code) => {
  const { BackendApiError } = await import('@dontskb/api-client');
  state.create
    .mockRejectedValueOnce(new BackendApiError(status as number, code as string, 'changed'))
    .mockResolvedValueOnce({ id: 'new-conversation' });
  const old = {
    source: 'personal' as const,
    profileId: 'b',
    expectedModelVersion: 'old',
    expectedRevision: 1,
    catalogRevision: 1,
  };
  const fresh = { ...old, expectedModelVersion: 'new', expectedRevision: 2, catalogRevision: 2 };
  const view = renderHook(() => usePersonalAgent());
  await act(async () => {
    await view.result.current.create(old, () => true);
  });
  expect(view.result.current.pendingCreate).toBeNull();
  await act(async () => {
    await view.result.current.create(fresh, () => true);
  });
  expect(state.create).toHaveBeenCalledTimes(2);
  expect(state.create.mock.calls[1]![1]).toEqual(fresh);
});

it('uses the retained revision when confirming a personal model after its old choice was cleared', async () => {
  state.selectionCleared = true;
  state.select.mockResolvedValue({ revision: 4, selection: { source: 'personal', profileId: 'b' } });
  const view = renderHook(() => usePersonalAgent('c'));
  await act(async () => {
    await view.result.current.chooseModel('b');
  });
  expect(state.select).toHaveBeenCalledWith(
    'c',
    expect.objectContaining({
      baseSelectionRevision: 3,
      selection: expect.objectContaining({ source: 'personal', profileId: 'b' }),
    }),
  );
});

it('keeps target-conversation error on null -> createdId transition and never leaks errors after switching away', async () => {
  let rejectFirst!: (reason: unknown) => void;
  state.create.mockResolvedValueOnce({ id: 'created-1' });
  state.postMessage.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        rejectFirst = reject;
      }),
  );
  const view = renderHook(() => usePersonalAgent());
  let createdId: string | undefined;
  await act(async () => {
    createdId = await view.result.current.create(undefined, () => true);
  });
  expect(createdId).toBe('created-1');

  let pendingSend!: ReturnType<typeof view.result.current.send>;
  await act(async () => {
    pendingSend = view.result.current.send('op-1', '首条消息', undefined, createdId);
  });
  expect(view.result.current.busy).toBe(true);

  await act(async () => {
    rejectFirst(Error('offline'));
    expect(await pendingSend).toEqual({
      ok: false,
      status: 'unconfirmed',
      reason: '未能确认是否送达，可重试核实',
    });
  });
  expect(view.result.current.error).toBeNull();
  expect(view.result.current.busy).toBe(false);

  // If user switches to another conversation while a targeted send is in flight, its failure must not leak.
  let rejectSecond!: (reason: unknown) => void;
  state.postMessage.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        rejectSecond = reject;
      }),
  );
  await act(async () => {
    pendingSend = view.result.current.send('op-2', '第二条消息', undefined, 'created-1');
  });
  await act(async () => {
    view.result.current.select('other-conversation');
  });
  await act(async () => {
    rejectSecond(Error('offline'));
    expect(await pendingSend).toEqual({
      ok: false,
      status: 'unconfirmed',
      reason: '未能确认是否送达，可重试核实',
    });
  });
  expect(view.result.current.conversationId).toBe('other-conversation');
  expect(view.result.current.error).toBeNull();
  expect(view.result.current.busy).toBe(false);
});

it('persists __new__ draft reasoning effort atomically on create, resets on new conversation, and updates existing conversations via PUT /reasoning-effort', async () => {
  state.create.mockResolvedValueOnce({ id: 'created-effort', reasoningEffort: 'high' });
  const view = renderHook(({ id }: { id: string | null }) => usePersonalAgent(id), {
    initialProps: { id: null as string | null },
  });

  expect(view.result.current.reasoningEffort).toBeNull();
  await act(async () => {
    expect(await view.result.current.setReasoningEffort('high')).toBe(true);
  });
  expect(view.result.current.reasoningEffort).toBe('high');
  expect(state.updateReasoningEffort).not.toHaveBeenCalled();

  await act(async () => {
    await view.result.current.create(undefined, () => true);
  });
  expect(state.create).toHaveBeenCalledWith(expect.any(String), undefined, undefined, 'high');
  expect(view.result.current.reasoningEffort).toBeNull();

  // Existing conversation updates via PUT /reasoning-effort and exposes inline error on failure
  state.snapshot.mockResolvedValue({
    conversation: { id: 'c', reasoningEffort: 'medium', sequence: 1, updatedAt: '2026-12-05T10:00:00Z' },
    messages: [],
    references: [],
    sequence: 1,
    tasks: [],
  });
  state.updateReasoningEffort
    .mockResolvedValueOnce({ id: 'c', reasoningEffort: 'high', updatedAt: '2026-12-05T10:01:00Z' })
    .mockRejectedValueOnce(new BackendApiError(400, 'invalid_input', '当前模型不支持所选思考强度'));

  view.rerender({ id: 'c' });
  await waitFor(() => expect(view.result.current.reasoningEffort).toBe('medium'));

  await act(async () => {
    expect(await view.result.current.setReasoningEffort('high')).toBe(true);
  });
  expect(state.updateReasoningEffort).toHaveBeenCalledWith('c', 'high');
  expect(view.result.current.reasoningEffort).toBe('high');

  await act(async () => {
    expect(await view.result.current.setReasoningEffort('xhigh')).toBe(false);
  });
  expect(view.result.current.reasoningEffortError).toBe('当前模型不支持所选思考强度');

  // Switching back to new conversation clears draft effort and errors
  view.rerender({ id: null });
  expect(view.result.current.reasoningEffort).toBeNull();
  expect(view.result.current.reasoningEffortError).toBeNull();
});
