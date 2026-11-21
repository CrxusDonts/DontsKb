import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ owner: 'first', snapshot: vi.fn(), backend: {}, submit: vi.fn(), resume: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => state.backend }));
vi.mock('../../../../src/features/auth/auth-client', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('../../../../src/features/auth/account-scope', () => ({ useAccountId: () => state.owner }));
vi.mock('../../../../src/platform/runtime', () => ({ getPlatform: () => ({ apiOrigin: 'https://example.test' }) }));
vi.mock('../../../../src/features/personal-agent/personal-agent-api', () => ({
  createPersonalAgentApi: () => ({
    snapshot: state.snapshot,
    submit: (...args: unknown[]) => state.submit(...args),
    resume: (...args: unknown[]) => state.resume(...args),
    observe: async function* () {
      await new Promise(() => {});
    },
  }),
}));
vi.mock('../../../../src/features/personal-agent/skills/agent-skills-api', () => ({
  createAgentSkillsApi: () => ({}),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ refetch: vi.fn() }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

import { usePersonalAgent } from '../../../../src/features/personal-agent/runtime/use-personal-agent';

beforeEach(() => {
  state.owner = 'first';
  state.snapshot.mockReset();
  localStorage.clear();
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
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, tasks: [] });
  state.submit = vi.fn(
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
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, tasks: [] });
  let rejectOld!: (reason: Error) => void;
  let resolveNew!: () => void;
  state.submit = vi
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
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, tasks: [] });
  state.submit = vi
    .fn()
    .mockRejectedValueOnce(Error('offline'))
    .mockImplementationOnce(() => new Promise(() => {}));
  const renders: Array<{ owner: string; error: string | null; busy: boolean; connected: boolean }> = [];
  const view = renderHook(() => {
    const a = usePersonalAgent('c');
    renders.push({ owner: a.owner!, error: a.error, busy: a.busy, connected: a.connected });
    return a;
  });
  await waitFor(() => expect(view.result.current.connected).toBe(true));
  await act(async () => {
    await view.result.current.send('first', 'one');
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
  state.snapshot.mockImplementation(async (id: string) => ({ conversation: { id }, sequence: 1, tasks: [] }));
  state.submit = vi.fn().mockRejectedValueOnce(Error('offline'));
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
    await view.result.current.send('op', 'hello');
  });
  expect(view.result.current.error).not.toBeNull();
  view.rerender({ id: 'b' });
  expect(renders.find(value => value.id === 'b')).toEqual({ id: 'b', error: null, connected: false });
});
it('does not let an older same-scope action clear a newer action busy state', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, tasks: [] });
  let firstDone!: () => void;
  let secondDone!: () => void;
  state.submit = vi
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
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, tasks: [] });
  let reject!: (reason: Error) => void;
  state.resume = vi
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
  expect(state.resume).toHaveBeenCalledTimes(2);
  expect(state.resume.mock.calls[1]![1]).toBe(state.resume.mock.calls[0]![1]);
});

it('keeps a pending action busy when observation reconnects in the same scope', async () => {
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, tasks: [] });
  let finish!: () => void;
  state.submit = vi.fn(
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
it('asks for renewed model confirmation after a stale selection without losing input', async () => {
  const { BackendApiError } = await import('@dontskb/api-client');
  state.snapshot.mockResolvedValue({ conversation: { id: 'c' }, sequence: 1, tasks: [] });
  state.submit = vi.fn().mockRejectedValue(new BackendApiError(503, 'agent_model_unavailable', 'unavailable'));
  const view = renderHook(() => usePersonalAgent('c'));
  await waitFor(() => expect(view.result.current.snapshot).not.toBeNull());
  let result: unknown;
  await act(async () => {
    result = await view.result.current.send('op', '保留输入');
  });
  expect(result).toBe('rejected');
  expect(view.result.current.error).toContain('模型');
  expect(view.result.current.error).toContain('重新确认');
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
