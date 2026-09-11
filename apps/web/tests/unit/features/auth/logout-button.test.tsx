import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { describe, expect, it } from 'vitest';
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
