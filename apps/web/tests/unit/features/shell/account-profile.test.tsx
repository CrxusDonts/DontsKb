import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import * as auth from '../../../../src/features/auth/auth-client';
import { WorkspaceAppFrame } from '../../../../src/features/workspace/workspace-app-frame';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';

afterEach(() => vi.restoreAllMocks());

it.each(['workspace', 'standalone'] as const)(
  'shows the username and uppercase avatar in %s and caches the account',
  async kind => {
    vi.spyOn(auth.authSession, 'createSessionGuard').mockReturnValue(() => true);
    const fetch = vi.spyOn(auth, 'authenticatedFetch').mockResolvedValue(
      Response.json({
        code: 'success',
        desc: '成功',
        data: { id: 'account-id', username: 'owner' },
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui =
      kind === 'workspace' ? (
        <WorkspaceShell editor={<div />} />
      ) : (
        <WorkspaceAppFrame active="settings">
          <div />
        </WorkspaceAppFrame>
      );
    const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
    expect(await within(screen.getByRole('button', { name: '账户与设置' })).findByText('owner')).toBeVisible();
    expect(within(screen.getByRole('button', { name: '账户与设置' })).getByText('O')).toBeInTheDocument();
    expect(client.getQueryData(['auth', 'me'])).toEqual({ id: 'account-id', username: 'owner' });
    expect(client.getQueryCache().find({ queryKey: ['auth', 'me'] })?.options).toMatchObject({ staleTime: Infinity });
    const calls = fetch.mock.calls.length;
    view.unmount();
    render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
    expect(within(screen.getByRole('button', { name: '账户与设置' })).getByText('owner')).toBeVisible();
    expect(fetch.mock.calls.length).toBe(calls);
  },
);

it.each(['workspace', 'standalone'] as const)(
  'keeps the fallback account name while loading and after failure in %s',
  async kind => {
    vi.spyOn(auth.authSession, 'createSessionGuard').mockReturnValue(() => true);
    let fail!: (error: Error) => void;
    vi.spyOn(auth, 'authenticatedFetch').mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        {kind === 'workspace' ? (
          <WorkspaceShell editor={<div />} />
        ) : (
          <WorkspaceAppFrame active="settings">
            <div />
          </WorkspaceAppFrame>
        )}
      </QueryClientProvider>,
    );
    expect(screen.getByRole('button', { name: '账户与设置' })).toHaveTextContent('我的账户');
    await waitFor(() => expect(fail).toBeDefined());
    fail(new Error('offline'));
    await waitFor(() => expect(client.getQueryState(['auth', 'me'])?.status).toBe('error'));
    expect(screen.getByRole('button', { name: '账户与设置' })).toHaveTextContent('我的账户');
  },
);
