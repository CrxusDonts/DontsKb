import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createAuthSession } from '../../../../src/features/auth/auth-session';
import { sessionStorageKey } from '../../../../src/features/auth/auth-storage';
import { LogoutButton, SessionBoundary, useLogoutDeparture } from '../../../../src/features/auth/logout-button';

describe('logout lifecycle', () => {
  it('offers a working retry after persistent credential deletion fails without restoring private access', async () => {
    const data = new Map<string, string>();
    let durable: string | null = null;
    let removals = 0;
    let release = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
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
      persistSession: async value => {
        if (value === null) {
          if (++removals === 1) throw new Error('Keychain unavailable');
          await gate;
        }
        durable = value;
      },
      now: Date.now,
      apiOrigin: 'https://kb.test',
      lock: async run => run(),
      fetch: async input =>
        (input instanceof Request ? input.url : String(input)).endsWith('/logout')
          ? Response.json({ code: 'success', desc: '成功', data: null })
          : Response.json({
              code: 'success',
              desc: '成功',
              data: {
                tokenType: 'Bearer',
                token: 'opaque',
                expiresAt: '2099-01-01T00:00:00Z',
                user: { id: 'alice', username: 'alice' },
              },
            }),
    });
    await session.signIn('owner@example.test', 'password');
    const previous = durable;
    const queryClient = new QueryClient();
    queryClient.setQueryData(['private'], 'document contents');
    render(
      <QueryClientProvider client={queryClient}>
        <SessionBoundary session={session}>
          <p>Private document</p>
          <LogoutButton />
        </SessionBoundary>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: '退出登录' }));
    const retry = await screen.findByRole('button', { name: '重试退出' });
    expect(screen.getByRole('status')).toHaveTextContent('无法完成退出');
    expect(screen.queryByText('Private document')).not.toBeInTheDocument();
    expect(queryClient.getQueryData(['private'])).toBeUndefined();
    expect(await session.getAccessToken()).toBeNull();
    expect(session.createSessionGuard()()).toBe(false);
    expect(durable).toBe(previous);
    expect(data.get(sessionStorageKey('https://kb.test'))).toBe(previous);
    await userEvent.click(retry);
    await waitFor(() => expect(removals).toBe(2));
    expect(screen.getByRole('button', { name: '正在退出…' })).toBeDisabled();
    expect(await session.getAccessToken()).toBeNull();
    await act(async () => {
      release();
    });
    expect(await screen.findByText('已退出登录。')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重试退出' })).not.toBeInTheDocument();
    expect(durable).toBeNull();
    expect(data.has(sessionStorageKey('https://kb.test'))).toBe(false);
    expect(await session.getAccessToken()).toBeNull();
  });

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
        if ((input instanceof Request ? input.url : String(input)).endsWith('/logout')) throw new Error('offline');
        return Response.json({
          code: 'success',
          desc: '成功',
          data: {
            tokenType: 'Bearer',
            token: 'opaque',
            expiresAt: '2099-01-01T00:00:00Z',
            user: { id: 'alice', username: 'alice' },
          },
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

it('shows login when the session was already revoked before SessionBoundary subscribed', async () => {
  const data = new Map<string, string>();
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
    fetch: async () =>
      Response.json({
        code: 'success',
        desc: '成功',
        data: {
          tokenType: 'Bearer',
          token: 'opaque',
          expiresAt: '2099-01-01T00:00:00Z',
          user: { id: 'alice', username: 'alice' },
        },
      }),
  });
  await session.signIn('owner@example.test', 'password');
  await session.rejectToken('opaque');

  const queryClient = new QueryClient();
  queryClient.setQueryData(['private'], 'document contents');
  render(
    <QueryClientProvider client={queryClient}>
      <SessionBoundary session={session}>
        <p>Private document</p>
      </SessionBoundary>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('button', { name: '登录' })).toBeVisible();
  expect(screen.queryByText('Private document')).not.toBeInTheDocument();
  expect(queryClient.getQueryData(['private'])).toBeUndefined();
});

it('subscribes before child effects run so a cold-start child expiry triggers login', async () => {
  const data = new Map<string, string>();
  let now = Date.parse('2026-11-20T06:00:00Z');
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
    now: () => now,
    apiOrigin: 'https://kb.test',
    lock: async run => run(),
    fetch: async () =>
      Response.json({
        code: 'success',
        desc: '成功',
        data: {
          tokenType: 'Bearer',
          token: 'opaque',
          expiresAt: '2026-11-20T06:00:01Z',
          user: { id: 'alice', username: 'alice' },
        },
      }),
  });
  await session.signIn('owner@example.test', 'password');
  now = Date.parse('2026-11-20T06:00:02Z');

  function ColdStartChild() {
    useEffect(() => {
      void session.getAccessToken();
    }, []);
    return <p>Private document</p>;
  }

  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={session} enforceSession={false}>
        <ColdStartChild />
      </SessionBoundary>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('button', { name: '登录' })).toBeVisible();
  expect(screen.queryByText('Private document')).not.toBeInTheDocument();
});
