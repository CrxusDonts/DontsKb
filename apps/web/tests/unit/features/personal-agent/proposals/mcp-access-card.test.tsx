import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import { McpAccessCard } from '../../../../../src/features/personal-agent/proposals/mcp-access-card';

it('binds the original proposal and selected repository after connecting inline, and reuses a lost decision', async () => {
  const proposal = {
    id: 'p',
    taskId: 't',
    kind: 'mcp_access' as const,
    status: 'pending' as const,
    digest: 'a'.repeat(64),
    goalRevision: 1,
    baseRevision: 0,
    targetId: '',
    summary: '',
    expiresAt: new Date().toISOString(),
  };
  const connection = {
    id: 'c',
    name: 'GitHub',
    profile: 'github',
    authMode: 'bearer',
    authorizationStatus: 'authorized',
  };
  const api = {
    connections: vi.fn().mockResolvedValue([]),
    connectionOptions: vi.fn().mockResolvedValue([{ profile: 'github', oauthAvailable: false }]),
    createConnection: vi.fn().mockResolvedValue(connection),
    probeConnection: vi.fn().mockResolvedValue({ ...connection, testedAt: 'now' }),
    authorizeMcp: vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ...proposal, status: 'applied' }),
  } as unknown as PersonalAgentApi;
  const decide = vi.fn();
  render(
    <McpAccessCard
      api={api}
      scope="owner"
      proposal={proposal}
      access={{ service: 'github', reason: '查询开放 Issue', suggestedResource: 'org/repo' }}
      status="pending"
      busy={false}
      canDispatch={() => true}
      onDecision={decide}
      onReject={vi.fn()}
    />,
  );
  const credential = await screen.findByLabelText('GitHub 访问令牌');
  const allow = screen.getByRole('button', { name: '授权并继续' });
  expect(allow).toBeDisabled();
  fireEvent.change(credential, { target: { value: 'test-only' } });
  fireEvent.click(screen.getByRole('button', { name: '连接 GitHub' }));
  await waitFor(() => expect(allow).toBeEnabled());
  expect(api.authorizeMcp).not.toHaveBeenCalled();
  fireEvent.click(allow);
  await screen.findByRole('alert');
  fireEvent.click(allow);
  await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
  const calls = vi.mocked(api.authorizeMcp).mock.calls;
  expect(calls[0]).toEqual([
    'p',
    { operationId: expect.any(String), digest: proposal.digest, connectionId: 'c', resource: 'org/repo' },
  ]);
  expect(calls[1]).toEqual(calls[0]);
});

it('returns from browser OAuth to the original card and probes the authorized connection', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  try {
    const proposal = {
      id: 'oauth-request',
      taskId: 't',
      kind: 'mcp_access' as const,
      status: 'pending' as const,
      digest: 'b'.repeat(64),
      goalRevision: 1,
      baseRevision: 0,
      targetId: '',
      summary: '',
      expiresAt: new Date().toISOString(),
    };
    const c = { id: 'oauth', name: 'GitHub', profile: 'github', authMode: 'oauth' };
    const api = {
      connectionOptions: vi.fn().mockResolvedValue([{ profile: 'github', oauthAvailable: true }]),
      connections: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValue([{ ...c, authorizationStatus: 'authorized' }]),
      createConnection: vi.fn().mockResolvedValue({ ...c, authorizationStatus: 'required' }),
      startConnectionOAuth: vi.fn().mockResolvedValue({
        authorizationUrl: 'https://github.com/login/oauth/authorize?state=test',
        expiresAt: new Date(Date.now() + 120000).toISOString(),
      }),
      probeConnection: vi.fn().mockResolvedValue({ ...c, authorizationStatus: 'authorized', testedAt: 'now' }),
      authorizeMcp: vi.fn(),
    } as unknown as PersonalAgentApi;
    render(
      <McpAccessCard
        api={api}
        scope="owner"
        proposal={proposal}
        access={{ service: 'github', reason: '读取仓库', suggestedResource: 'org/test' }}
        status="pending"
        busy={false}
        canDispatch={() => true}
        onDecision={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '前往授权' }));
    expect(await screen.findByRole('link', { name: '打开服务授权页' })).toHaveAttribute(
      'href',
      'https://github.com/login/oauth/authorize?state=test',
    );
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByRole('button', { name: '授权并继续' })).toBeEnabled());
    expect(api.probeConnection).toHaveBeenCalledExactlyOnceWith('oauth');
    expect(api.authorizeMcp).not.toHaveBeenCalled();
  } finally {
    open.mockRestore();
  }
});
