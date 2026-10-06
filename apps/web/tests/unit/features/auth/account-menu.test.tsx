import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { AccountMenu, SessionBoundary } from '../../../../src/features/auth/logout-button';
it('keeps logout inside the account menu and restores focus after Escape', async () => {
  const logout = vi.fn(async () => ({ remoteRevoked: true }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true, logout }}>
        <AccountMenu />
      </SessionBoundary>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', { name: '设置与帮助' });
  expect(screen.queryByRole('menuitem', { name: '退出登录' })).not.toBeInTheDocument();
  await user.click(trigger);
  expect(screen.getByRole('menuitem', { name: '退出登录' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu', { name: '工作区工具' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(logout).not.toHaveBeenCalled();
});

it('still closes the account menu when keyboard focus leaves it', async () => {
  const logout = vi.fn(async () => ({ remoteRevoked: true }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true, logout }}>
        <AccountMenu />
        <button type="button">Outside</button>
      </SessionBoundary>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '设置与帮助' }));

  await user.tab();

  expect(screen.queryByRole('menu', { name: '工作区工具' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus();
  expect(logout).not.toHaveBeenCalled();
});
