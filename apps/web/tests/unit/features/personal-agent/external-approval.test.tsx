import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { PersonalAgentApi } from '../../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../../src/features/personal-agent/proposals/proposal-controller';

vi.mock('../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner' }));
vi.mock('../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'http://local', storage: globalThis.localStorage, fetch: globalThis.fetch }),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
beforeEach(() => localStorage.clear());
it('never offers to submit an unknown remote write again and retains the original lookup operation across reload', async () => {
  const proposal = {
    id: 'proposal',
    taskId: 'task',
    kind: 'mcp_action' as const,
    targetId: 'connection',
    baseRevision: 3,
    goalRevision: 1,
    summary: '外部操作',
    digest: 'a'.repeat(64),
    status: 'unknown' as const,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const reconcile = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...proposal, status: 'executing' });
  const api = {
    proposal: vi.fn().mockResolvedValue({
      proposal,
      beforeTitle: '资源',
      beforeMarkdown: '版本3',
      afterTitle: '候选',
      afterMarkdown: '完整参数',
      beforeContent: null,
      afterContent: null,
      changedBlockIds: [],
      warnings: [],
    }),
    reconcile,
  } as unknown as PersonalAgentApi;
  const props = { proposal, api, scope: 'scope', close: vi.fn(), refresh: vi.fn() };
  const panel = render(
    <QueryClientProvider client={new QueryClient()}>
      <ProposalViewer {...props} />
    </QueryClientProvider>,
  );
  await screen.findByText('完整参数');
  expect(screen.queryByRole('button', { name: '确认服务操作' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '核实结果' }));
  await waitFor(() => expect(reconcile).toHaveBeenCalledTimes(1));
  await screen.findByRole('alert');
  const original = reconcile.mock.calls[0];
  panel.unmount();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProposalViewer {...props} />
    </QueryClientProvider>,
  );
  await screen.findByText('完整参数');
  fireEvent.click(screen.getByRole('button', { name: '核实结果' }));
  await waitFor(() => expect(reconcile).toHaveBeenCalledTimes(2));
  expect(reconcile.mock.calls[1]).toEqual(original);
});

it('keeps the immutable approval operation when a desktop inline preview becomes a mobile panel', async () => {
  let wide = true;
  const listeners = new Set<() => void>();
  const original = window.matchMedia;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: wide,
      addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
    }),
  });
  const proposal = {
    id: 'capture-proposal',
    taskId: 'task',
    kind: 'capture_note' as const,
    targetId: 'capture',
    baseRevision: 0,
    goalRevision: 1,
    summary: '创建一条未发布收集',
    digest: 'b'.repeat(64),
    status: 'pending' as const,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const decide = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...proposal, status: 'applied' });
  const api = {
    proposal: vi.fn().mockResolvedValue({
      proposal,
      beforeTitle: '新条目',
      beforeMarkdown: '尚未创建',
      afterTitle: '完整候选',
      afterMarkdown: '需要用户确认的完整文字',
      beforeContent: null,
      afterContent: null,
      changedBlockIds: [],
      warnings: [],
    }),
    decide,
  } as unknown as PersonalAgentApi;
  const panel = render(
    <QueryClientProvider client={new QueryClient()}>
      <ProposalViewer
        proposal={proposal}
        api={api}
        scope="responsive-approval"
        close={vi.fn()}
        refresh={vi.fn()}
        presentation="responsive"
      />
    </QueryClientProvider>,
  );
  try {
    await screen.findByRole('region', { name: '收集条目提案' });
    await screen.findByText('需要用户确认的完整文字');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存到收集箱' }));
    await screen.findByRole('alert');
    const operation = decide.mock.calls[0];
    act(() => {
      wide = false;
      listeners.forEach(listener => listener());
    });
    await screen.findByRole('dialog', { name: '收集条目提案' });
    expect(screen.queryByRole('region', { name: '收集条目提案' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '核实结果' }));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1]).toEqual(operation);
  } finally {
    panel.unmount();
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: original });
  }
});
it('reconciles authoritative unknown MCP operation even with an earlier local confirmation intent', async () => {
  const proposal = {
    id: 'late-mcp',
    taskId: 'task',
    kind: 'mcp_action' as const,
    targetId: 'connection',
    baseRevision: 3,
    goalRevision: 1,
    summary: '外部操作',
    digest: 'a'.repeat(64),
    status: 'unknown' as const,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const key = JSON.stringify(['dontskb:agent-approval:v1', 'scope', proposal.id]);
  localStorage.setItem(
    key,
    JSON.stringify({ action: 'confirm', digest: proposal.digest, operationId: '11111111-1111-4111-8111-111111111111' }),
  );
  const reconcile = vi.fn().mockResolvedValue({ ...proposal, status: 'executing' });
  const decide = vi.fn();
  const api = {
    proposal: vi.fn().mockResolvedValue({
      proposal,
      beforeTitle: '',
      beforeMarkdown: '',
      afterTitle: '',
      afterMarkdown: '参数',
      beforeContent: null,
      afterContent: null,
      changedBlockIds: [],
      warnings: [],
    }),
    reconcile,
    decide,
  } as unknown as PersonalAgentApi;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProposalViewer proposal={proposal} api={api} scope="scope" close={vi.fn()} refresh={vi.fn()} />
    </QueryClientProvider>,
  );
  await screen.findByText('参数');
  fireEvent.click(screen.getByRole('button', { name: '核实结果' }));
  await waitFor(() => expect(reconcile).toHaveBeenCalledTimes(1));
  expect(decide).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).not.toBeNull();
});

it('keeps a reconciled receipt when the initial proposal read completes later', async () => {
  const proposal = {
    id: 'delayed-mcp',
    taskId: 'task',
    kind: 'mcp_action' as const,
    targetId: 'connection',
    baseRevision: 3,
    goalRevision: 1,
    summary: '外部操作',
    digest: 'a'.repeat(64),
    status: 'unknown' as const,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  let finishRead!: (value: unknown) => void;
  const read = new Promise(resolve => {
    finishRead = resolve;
  });
  const receipt = {
    action: 'mcp_action',
    targetId: 'connection',
    operationId: 'op',
    revision: 3,
    resultHash: 'hash',
    changedBlockIds: [],
  };
  const api = {
    proposal: vi.fn().mockReturnValue(read),
    reconcile: vi.fn().mockResolvedValue({ ...proposal, status: 'applied', receipt }),
  } as unknown as PersonalAgentApi;
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <ProposalViewer proposal={proposal} api={api} scope="scope" close={vi.fn()} refresh={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '核实结果' }));
  await screen.findByText('服务结果已核实');
  await act(async () =>
    finishRead({
      proposal,
      beforeTitle: '',
      beforeMarkdown: '',
      afterTitle: '',
      afterMarkdown: '参数',
      beforeContent: null,
      afterContent: null,
      changedBlockIds: [],
      warnings: [],
    }),
  );
  expect(screen.getByText('服务结果已核实')).toBeVisible();
  view.rerender(
    <QueryClientProvider client={client}>
      <ProposalViewer proposal={proposal} api={api} scope="other-owner" close={vi.fn()} refresh={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(screen.queryByText('服务结果已核实')).not.toBeInTheDocument();
});
