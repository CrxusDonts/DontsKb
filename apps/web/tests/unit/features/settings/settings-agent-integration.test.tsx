import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SettingsPage } from '../../../../src/features/settings/settings-page';

vi.mock('../../../../src/app/capabilities', () => ({ personalAgentEnabled: () => true, legacyAgentEnabled: false }));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
  useBlocker: () => undefined,
  useNavigate: () => vi.fn(),
}));
vi.mock('../../../../src/features/personal-agent/memory-settings', () => ({
  MemorySettingsPanel: ({ presentation }: { presentation?: string }) => (
    <section aria-label="个人记忆" data-presentation={presentation}>
      记忆内容
    </section>
  ),
}));
vi.mock('../../../../src/features/personal-agent/connection-settings', () => ({
  ConnectionSettingsPanel: ({ presentation }: { presentation?: string }) => (
    <section aria-label="服务连接" data-presentation={presentation}>
      连接内容
    </section>
  ),
}));
vi.mock('../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner' }));
vi.mock('../../../../src/features/settings/settings-preferences', () => ({
  SettingsPreferences: () => <p>通用偏好</p>,
}));
function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsPage initialSection="Agent" />
    </QueryClientProvider>,
  );
}
it('opens Agent in the existing settings categories and renders content inline', () => {
  show();
  expect(screen.getByRole('navigation', { name: '设置分类' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Agent' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('region', { name: '个人记忆' })).toHaveAttribute('data-presentation', 'page');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('switches memory and connections within the settings page without opening another dialog', () => {
  show();
  fireEvent.click(screen.getByRole('tab', { name: '服务连接' }));
  expect(screen.getByRole('region', { name: '服务连接' })).toHaveAttribute('data-presentation', 'page');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

vi.mock('../../../../src/features/blog/blog-settings', () => ({
  BlogSettings: () => <section aria-label="博客设置">博客内容</section>,
}));
it('restores blog content when opening or refreshing a category deep link', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPage initialSection="博客" />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('region', { name: '博客设置' })).toBeVisible();
});
it('does not switch a routed category before navigation succeeds', () => {
  const change = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPage initialSection="Agent" onSectionChange={change} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '通用' }));
  expect(change).toHaveBeenCalledWith('通用');
  expect(screen.getByRole('button', { name: 'Agent' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('region', { name: '个人记忆' })).toBeVisible();
});
