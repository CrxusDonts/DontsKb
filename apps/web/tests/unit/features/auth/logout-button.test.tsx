import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createAuthSession } from '../../../../src/features/auth/auth-session';
import { LogoutButton, SessionBoundary, useLogoutDeparture } from '../../../../src/features/auth/logout-button';

describe('logout lifecycle', () => {
  it('honors departure cancellation, checkpoints before logout, clears private cache, preserves drafts and reports local-only failure', async () => {
    const data = new Map<string, string>([['draft', 'unsaved text']]);
    const session = createAuthSession({
      storage: {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => {
          data.set(key, value);
        },
        removeItem: key => {
          data.delete(key);
        },
      },
      now: Date.now,
      apiOrigin: 'https://kb.test',
      lock: async run => run(),
      fetch: async input => {
        if (String(input).endsWith('/logout')) throw new Error('offline');
        return Response.json({
          tokenType: 'Bearer',
          accessToken: 'access',
          expiresIn: 900,
          refreshToken: 'refresh',
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        });
      },
    });
    await session.signIn('owner@example.test', 'password');
    let allow = false;
    let checkpointed = false;
    const queryClient = new QueryClient();
    queryClient.setQueryData(['private'], 'document contents');
    function PrivatePage() {
      const register = useLogoutDeparture();
      useEffect(
        () =>
          register(async () => {
            if (!allow) return false;
            checkpointed = true;
            expect(await session.hasSession()).toBe(true);
            return true;
          }),
        [register],
      );
      return (
        <>
          <p>Private document</p>
          <LogoutButton />
        </>
      );
    }
    render(
      <QueryClientProvider client={queryClient}>
        <SessionBoundary session={session}>
          <PrivatePage />
        </SessionBoundary>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: '退出登录' }));
    expect(screen.getByText('Private document')).toBeInTheDocument();
    expect(await session.hasSession()).toBe(true);
    allow = true;
    await userEvent.click(screen.getByRole('button', { name: '退出登录' }));
    expect(await screen.findByText(/仅完成本机退出/)).toBeInTheDocument();
    expect(screen.queryByText('Private document')).not.toBeInTheDocument();
    expect(checkpointed).toBe(true);
    expect(queryClient.getQueryData(['private'])).toBeUndefined();
    expect(data.get('draft')).toBe('unsaved text');
    await act(async () => {
      session.handleStorageChange();
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument());
  });
});

it.each([
  ['child', 'parent'],
  ['parent', 'child'],
])('retains independent logout registrations after %s then %s unmount', async (first, second) => {
  const guards = {
    parent: vi.fn(async () => false),
    child: vi.fn(async () => true),
    sibling: vi.fn(async () => false),
  };
  const session = { hasSession: async () => true, logout: vi.fn(async () => ({ remoteRevoked: true })) };
  function Guard({ name }: { name: keyof typeof guards }) {
    const register = useLogoutDeparture();
    useEffect(() => register(guards[name]), [register, name]);
    return null;
  }
  const client = new QueryClient();
  const tree = (names: (keyof typeof guards)[]) => (
    <QueryClientProvider client={client}>
      <SessionBoundary session={session}>
        {names.map(name => (
          <Guard key={name} name={name} />
        ))}
        <LogoutButton />
      </SessionBoundary>
    </QueryClientProvider>
  );
  const view = render(tree(['parent', 'child', 'sibling']));
  view.rerender(tree(['parent', 'child', 'sibling'].filter(name => name !== first) as (keyof typeof guards)[]));
  view.rerender(
    tree(['parent', 'child', 'sibling'].filter(name => name !== first && name !== second) as (keyof typeof guards)[]),
  );
  await userEvent.click(screen.getByRole('button', { name: '退出登录' }));
  expect(guards.sibling).toHaveBeenCalledOnce();
  expect(session.logout).not.toHaveBeenCalled();
});
it('closing a nested guard restores dirty parent protection', async () => {
  const session = { hasSession: async () => true, logout: vi.fn(async () => ({ remoteRevoked: true })) };
  const parent = vi.fn(async () => false),
    child = vi.fn(async () => true);
  function Guard({ guard }: { guard: () => Promise<boolean> }) {
    const register = useLogoutDeparture();
    useEffect(() => register(guard), [register, guard]);
    return null;
  }
  const client = new QueryClient();
  const tree = (open: boolean) => (
    <QueryClientProvider client={client}>
      <SessionBoundary session={session}>
        <Guard guard={parent} />
        {open && <Guard guard={child} />}
        <LogoutButton />
      </SessionBoundary>
    </QueryClientProvider>
  );
  const view = render(tree(true));
  view.rerender(tree(false));
  await userEvent.click(screen.getByRole('button', { name: '退出登录' }));
  expect(parent).toHaveBeenCalledOnce();
  expect(session.logout).not.toHaveBeenCalled();
  parent.mockResolvedValue(true);
  await userEvent.click(screen.getByRole('button', { name: '退出登录' }));
  expect(session.logout).toHaveBeenCalledOnce();
});

it('busy work vetoes before a newer dirty guard requests discard confirmation', async () => {
  const session = { hasSession: async () => true, logout: vi.fn(async () => ({ remoteRevoked: true })) };
  const busy = vi.fn(async () => false);
  const dirty = vi.fn(async () => true);
  function Guards() {
    const register = useLogoutDeparture();
    useEffect(() => {
      const unregisterBusy = register(busy, { isBusy: () => true });
      const unregisterDirty = register(dirty);
      return () => {
        unregisterBusy();
        unregisterDirty();
      };
    }, [register]);
    return <LogoutButton />;
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={session}>
        <Guards />
      </SessionBoundary>
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: '退出登录' }));
  expect(busy).toHaveBeenCalledOnce();
  expect(dirty).not.toHaveBeenCalled();
  expect(session.logout).not.toHaveBeenCalled();
});
