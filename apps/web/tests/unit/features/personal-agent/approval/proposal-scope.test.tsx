import type { BackendComponents } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../../../src/features/personal-agent/proposals/proposal-controller';

vi.mock('../../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner' }));
vi.mock('../../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'http://local', storage: localStorage }),
}));
const p: BackendComponents['schemas']['AgentProposal'] = {
  id: 'p',
  taskId: 't',
  kind: 'document_edit' as const,
  targetId: 'doc',
  baseRevision: 1,
  goalRevision: 1,
  summary: '摘要',
  digest: 'a'.repeat(64),
  status: 'pending',
  expiresAt: '2099-01-01T00:00:00Z',
};
const detail = (title: string, proposal = p) => ({
  proposal,
  beforeTitle: title,
  afterTitle: title,
  beforeMarkdown: '旧',
  afterMarkdown: '新',
  beforeContent: null,
  afterContent: null,
  warnings: [],
  changedBlockIds: [],
});
function setup(api: PersonalAgentApi, beforeConfirm?: () => Promise<boolean>) {
  const cache = new QueryClient();
  const node = (scope: string, proposal = p) => (
    <QueryClientProvider client={cache}>
      <ProposalViewer
        proposal={proposal}
        api={api}
        scope={scope}
        close={() => {}}
        refresh={() => {}}
        beforeConfirm={beforeConfirm}
        presentation="inline"
      />
    </QueryClientProvider>
  );
  return { ...render(node('A')), node };
}
it('masks same-id old detail and pending on the first render after scope change', async () => {
  localStorage.clear();
  const api = {
    proposal: vi
      .fn()
      .mockResolvedValueOnce(detail('私有A'))
      .mockImplementation(() => new Promise(() => {})),
  } as unknown as PersonalAgentApi;
  const view = setup(api);
  await screen.findByRole('heading', { name: '修改《私有A》' });
  view.rerender(view.node('B'));
  expect(screen.queryByText(/私有A/)).not.toBeInTheDocument();
});
it('does not let an old pending detail override an authoritative terminal proposal', async () => {
  const api = {
    proposal: vi
      .fn()
      .mockResolvedValueOnce(detail('文章'))
      .mockImplementation(() => new Promise(() => {})),
  } as unknown as PersonalAgentApi;
  const view = setup(api);
  await screen.findByRole('heading', { name: '修改《文章》' });
  view.rerender(view.node('A', { ...p, status: 'rejected' }));
  expect(screen.queryByRole('button', { name: '查看并确认' })).not.toBeInTheDocument();
  expect(screen.getByText('提案已拒绝')).toBeVisible();
});
it('does not dispatch a confirm when the editor guard resolves after A to B to A', async () => {
  localStorage.clear();
  let release!: (value: boolean) => void;
  const guard = vi.fn(
    () =>
      new Promise<boolean>(resolve => {
        release = resolve;
      }),
  );
  const api = { proposal: vi.fn().mockResolvedValue(detail('文章')), decide: vi.fn() } as unknown as PersonalAgentApi;
  const view = setup(api, guard);
  fireEvent.click(await screen.findByRole('button', { name: '查看并确认' }));
  const save = await screen.findByRole('button', { name: '保存修改' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(guard).toHaveBeenCalled());
  view.rerender(view.node('B'));
  view.rerender(view.node('A'));
  await act(async () => {
    release(true);
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  await waitFor(() => expect(api.decide).not.toHaveBeenCalled());
});
it('does not dispatch a confirm when a terminal proposal arrives during the editor guard', async () => {
  localStorage.clear();
  let release!: (value: boolean) => void;
  const guard = vi.fn(
    () =>
      new Promise<boolean>(resolve => {
        release = resolve;
      }),
  );
  const api = { proposal: vi.fn().mockResolvedValue(detail('文章')), decide: vi.fn() } as unknown as PersonalAgentApi;
  const view = setup(api, guard);
  fireEvent.click(await screen.findByRole('button', { name: '查看并确认' }));
  const save = await screen.findByRole('button', { name: '保存修改' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(guard).toHaveBeenCalled());
  view.rerender(view.node('A', { ...p, status: 'rejected' }));
  await act(async () => {
    release(true);
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  expect(api.decide).not.toHaveBeenCalled();
});
it('ignores a late detail response after switching scope', async () => {
  let resolve!: (value: unknown) => void;
  const api = {
    proposal: vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise(done => {
            resolve = done;
          }),
      )
      .mockResolvedValue(detail('公开B')),
  } as unknown as PersonalAgentApi;
  const view = setup(api);
  await waitFor(() => expect(api.proposal).toHaveBeenCalledTimes(1));
  view.rerender(view.node('B'));
  await screen.findByRole('heading', { name: '修改《公开B》' });
  await act(async () => {
    resolve(detail('私有A'));
  });
  expect(screen.queryByText(/私有A/)).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '修改《公开B》' })).toBeVisible();
});
it('retains a terminal SSE status when the subsequent detail request returns stale pending', async () => {
  let resolve!: (value: unknown) => void;
  const api = {
    proposal: vi
      .fn()
      .mockResolvedValueOnce(detail('文章'))
      .mockImplementationOnce(
        () =>
          new Promise(done => {
            resolve = done;
          }),
      ),
  } as unknown as PersonalAgentApi;
  const view = setup(api);
  await screen.findByRole('heading', { name: '修改《文章》' });
  view.rerender(view.node('A', { ...p, status: 'rejected' }));
  await waitFor(() => expect(api.proposal).toHaveBeenCalledTimes(2));
  await act(async () => {
    resolve(detail('旧详情'));
  });
  expect(screen.getByText('提案已拒绝')).toBeVisible();
  expect(screen.queryByRole('button', { name: '查看并确认' })).not.toBeInTheDocument();
});
it('does not dispatch after the review owner unmounts during the editor guard', async () => {
  localStorage.clear();
  let release!: (value: boolean) => void;
  const guard = vi.fn(
    () =>
      new Promise<boolean>(resolve => {
        release = resolve;
      }),
  );
  const api = { proposal: vi.fn().mockResolvedValue(detail('文章')), decide: vi.fn() } as unknown as PersonalAgentApi;
  const view = setup(api, guard);
  fireEvent.click(await screen.findByRole('button', { name: '查看并确认' }));
  const save = await screen.findByRole('button', { name: '保存修改' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(guard).toHaveBeenCalled());
  view.unmount();
  await act(async () => {
    release(true);
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  expect(api.decide).not.toHaveBeenCalled();
});
it('does not let a non-applied stale receipt hide an authoritative rejected status', async () => {
  const receipt = {
    action: 'document_edit' as const,
    targetId: 'doc',
    operationId: 'op',
    revision: 1,
    resultHash: 'hash',
    changedBlockIds: [],
  };
  const api = {
    proposal: vi.fn().mockResolvedValue(detail('文章', { ...p, status: 'unknown', receipt })),
  } as unknown as PersonalAgentApi;
  const view = setup(api);
  await screen.findByRole('heading', { name: '修改《文章》' });
  view.rerender(view.node('A', { ...p, status: 'rejected' }));
  expect(screen.getByText('提案已拒绝')).toBeVisible();
});
it.each(['applied', 'rejected'] as const)(
  'settles a pending operation after authoritative SSE reports %s',
  async status => {
    localStorage.clear();
    const create = { ...p, kind: 'document_create' as const, targetId: 'create', baseRevision: 0 };
    const api = {
      proposal: vi.fn().mockResolvedValue(detail('文章', create)),
      decide: vi.fn().mockRejectedValue(Error('offline')),
    } as unknown as PersonalAgentApi;
    const cache = new QueryClient();
    const node = (proposal: BackendComponents['schemas']['AgentProposal']) => (
      <QueryClientProvider client={cache}>
        <ProposalViewer
          proposal={proposal}
          api={api}
          scope="sse"
          close={() => {}}
          refresh={() => {}}
          presentation="inline"
        />
      </QueryClientProvider>
    );
    const view = render(node(create));
    fireEvent.click(await screen.findByRole('button', { name: '查看并确认' }));
    const save = await screen.findByRole('button', { name: '创建文章' });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await screen.findByText(/审批结果尚未确认/);
    const storageKey = JSON.stringify(['dontskb:agent-approval:v1', 'sse', 'p']);
    expect(localStorage.getItem(storageKey)).not.toBeNull();
    const receipt =
      status === 'applied'
        ? {
            action: 'document_create' as const,
            targetId: 'saved',
            operationId: 'op',
            revision: 1,
            resultHash: 'hash',
            changedBlockIds: [],
          }
        : null;
    view.rerender(node({ ...create, status, ...(receipt ? { receipt } : {}) }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(api.decide).toHaveBeenCalledTimes(1);
    if (status === 'applied')
      expect(screen.getByRole('link', { name: '文章', exact: true })).toHaveAttribute('href', '/documents/saved');
    else expect(screen.getByText('提案已拒绝')).toBeVisible();
  },
);
it('keeps an unknown intent when SSE says applied without a receipt and checks without redispatch', async () => {
  localStorage.clear();
  const create = { ...p, kind: 'document_create' as const, targetId: 'create', baseRevision: 0 };
  const api = {
    proposal: vi.fn().mockResolvedValue(detail('文章', create)),
    decide: vi.fn().mockRejectedValue(Error('offline')),
    operation: vi.fn().mockResolvedValue(null),
  } as unknown as PersonalAgentApi;
  const cache = new QueryClient();
  const node = (proposal: BackendComponents['schemas']['AgentProposal']) => (
    <QueryClientProvider client={cache}>
      <ProposalViewer
        proposal={proposal}
        api={api}
        scope="sse-missing"
        close={() => {}}
        refresh={() => {}}
        presentation="inline"
      />
    </QueryClientProvider>
  );
  const view = render(node(create));
  fireEvent.click(await screen.findByRole('button', { name: '查看并确认' }));
  const save = await screen.findByRole('button', { name: '创建文章' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await screen.findByText(/审批结果尚未确认/);
  view.rerender(node({ ...create, status: 'applied' }));
  fireEvent.click(await screen.findByRole('button', { name: '核实结果' }));
  await waitFor(() => expect(api.operation).toHaveBeenCalled());
  expect(api.decide).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem(JSON.stringify(['dontskb:agent-approval:v1', 'sse-missing', 'p']))).not.toBeNull();
});
it('keeps the original operation while the server reports executing and checks without redispatch', async () => {
  localStorage.clear();
  const create = { ...p, kind: 'document_create' as const, targetId: 'create', baseRevision: 0 };
  const api = {
    proposal: vi.fn().mockResolvedValue(detail('文章', create)),
    decide: vi.fn().mockResolvedValue({ ...create, status: 'executing' }),
    operation: vi.fn().mockResolvedValue(null),
  } as unknown as PersonalAgentApi;
  const cache = new QueryClient();
  render(
    <QueryClientProvider client={cache}>
      <ProposalViewer
        proposal={create}
        api={api}
        scope="executing"
        close={() => {}}
        refresh={() => {}}
        presentation="inline"
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '查看并确认' }));
  const save = await screen.findByRole('button', { name: '创建文章' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  const verify = await screen.findByRole('button', { name: '核实结果' });
  expect(localStorage.getItem(JSON.stringify(['dontskb:agent-approval:v1', 'executing', 'p']))).not.toBeNull();
  fireEvent.click(verify);
  await waitFor(() => expect(api.operation).toHaveBeenCalled());
  expect(api.decide).toHaveBeenCalledTimes(1);
});
