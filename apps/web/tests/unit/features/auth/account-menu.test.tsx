import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SessionBoundary } from '../../../../src/features/auth/session-boundary';
import { AccountMenu } from '../../../../src/features/shell/account-menu';

it('keeps logout inside the account menu and restores focus after Escape', async () => {
  const logout = vi.fn(async () => ({ remoteRevoked: true }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true, logout }}>
        <AccountMenu displayName="Donts" onSettings={vi.fn()} onOpenTrash={vi.fn()} onOpenShortcuts={vi.fn()} />
      </SessionBoundary>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', { name: '账户与设置' });
  expect(screen.queryByRole('menuitem', { name: '退出登录' })).not.toBeInTheDocument();
  await user.click(trigger);
  const menu = screen.getByRole('menu');
  expect(screen.getByRole('menuitem', { name: '退出登录' })).toBeVisible();

  fireEvent.keyDown(menu, { key: 'Escape', isComposing: true });
  expect(screen.getByRole('menu')).toBeVisible();

  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(logout).not.toHaveBeenCalled();
});

it('contains Tab inside the modal account menu and returns focus to trigger on action select', async () => {
  const logout = vi.fn(async () => ({ remoteRevoked: true }));
  const onSettings = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true, logout }}>
        <AccountMenu displayName="Donts" onSettings={onSettings} onOpenTrash={vi.fn()} onOpenShortcuts={vi.fn()} />
        <button type="button">Outside</button>
      </SessionBoundary>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', { name: '账户与设置' });
  await user.click(trigger);

  await user.tab();
  expect(screen.getByRole('menu')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Outside', hidden: true })).not.toHaveFocus();

  await user.click(screen.getByRole('menuitem', { name: '设置' }));
  expect(onSettings).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(logout).not.toHaveBeenCalled();
});
