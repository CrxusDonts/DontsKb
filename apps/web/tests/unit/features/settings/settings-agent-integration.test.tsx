import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BlogPage } from '../../../../src/features/blog/blog-page';
import { SettingsPage } from '../../../../src/features/settings/settings-page';

vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
  useBlocker: () => undefined,
  useNavigate: () => vi.fn(),
  useRouter: () => undefined,
}));
vi.mock('../../../../src/features/personal-agent/personal-agent-api', () => ({
  createPersonalAgentApi: () => ({
    memories: async () => [],
    memorySettings: async () => ({ enabled: false, revision: 1 }),
    connectionOptions: async () => [],
    connections: async () => [],
    list: async () => [{ id: 'conversation', title: '测试会话' }],
    captureGrants: async () => [],
  }),
}));
const account = vi.hoisted(() => ({ owner: 'owner' }));
vi.mock('../../../../src/features/auth/account-scope', () => ({ useAccountId: () => account.owner }));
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
  expect(screen.getByRole('group', { name: '长期记忆' })).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('separates memory from connections and capture authorization without subtabs or dialogs', () => {
  show();
  expect(screen.queryByRole('tab', { name: '服务连接' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '连接与授权' }));
  expect(screen.getByRole('group', { name: 'Tavily 网页搜索' })).toBeVisible();
  expect(screen.getByRole('group', { name: 'E2B 代码沙箱' })).toBeVisible();
  expect(screen.getByRole('group', { name: '服务连接' })).toBeVisible();
  expect(screen.getByRole('group', { name: '收集授权' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '授权会话' })).toBeVisible();
  expect(screen.queryByRole('switch', { name: '长期记忆' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

vi.mock('../../../../src/features/blog/blog-settings', () => ({
  BlogSettings: () => (
    <section aria-label="博客设置">
      <input aria-label="测试本地资料" />
    </section>
  ),
}));
it('renders blog content in its dedicated management page', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BlogPage />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('region', { name: '博客设置' })).toBeVisible();
  expect(screen.getByRole('link', { name: /^博客(?:管理)?$/ })).toHaveAttribute('aria-current', 'page');
});
it('does not retain another owner local blog form after account change', () => {
  account.owner = 'owner';
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <BlogPage />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText('测试本地资料'), { target: { value: '私有草稿' } });
  account.owner = 'another';
  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <BlogPage />
    </QueryClientProvider>,
  );
  expect(screen.getByLabelText('测试本地资料')).toHaveValue('');
  account.owner = 'owner';
});
it('restores the blog scroll position only within the same owner', () => {
  sessionStorage.clear();
  account.owner = 'owner';
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <BlogPage />
    </QueryClientProvider>,
  );
  const content = screen.getByRole('region', { name: '博客管理' }).querySelector<HTMLElement>('.overflow-y-auto')!;
  content.scrollTop = 170;
  fireEvent.scroll(content);
  view.unmount();
  render(
    <QueryClientProvider client={client}>
      <BlogPage />
    </QueryClientProvider>,
  );
  expect(
    screen.getByRole('region', { name: '博客管理' }).querySelector<HTMLElement>('.overflow-y-auto')!.scrollTop,
  ).toBe(170);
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
  expect(screen.getByRole('group', { name: '长期记忆' })).toBeVisible();
});
it('shows the new header and a return link without an Escape navigation handler', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPage returnTo="/agent" />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('link', { name: '返回' })).toHaveAttribute('href', '/agent');
  expect(screen.getByRole('heading', { name: '通用' })).toBeVisible();
  expect(screen.getByText('外观偏好会自动保存，并在你的其他设备上恢复。')).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getByRole('heading', { name: '通用' })).toBeVisible();
});
it('opens a legacy connections link in its new category', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPage initialSection="连接与授权" agentTab="connections" />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('heading', { name: '连接与授权' })).toBeVisible();
  expect(screen.getByRole('group', { name: 'Tavily 网页搜索' })).toBeVisible();
  expect(screen.getByRole('group', { name: 'E2B 代码沙箱' })).toBeVisible();
  expect(screen.getByRole('group', { name: '服务连接' })).toBeVisible();
});

it('resets only the content scroll after a routed category is confirmed', () => {
  const client = new QueryClient();
  const change = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <SettingsPage initialSection="通用" onSectionChange={change} />
    </QueryClientProvider>,
  );
  const content = screen.getByRole('heading', { name: '通用' }).closest('section')!;
  content.scrollTop = 250;
  fireEvent.click(screen.getByRole('button', { name: '数据管理' }));
  expect(change).toHaveBeenCalledWith('数据管理');
  expect(content.scrollTop).toBe(250);
  expect(screen.getByRole('heading', { name: '通用' })).toBeVisible();
  view.rerender(
    <QueryClientProvider client={client}>
      <SettingsPage initialSection="数据管理" onSectionChange={change} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('heading', { name: '数据管理' })).toBeVisible();
  expect(content.scrollTop).toBe(0);
});

it('positions legacy capture-permissions links after the category scroll reset', async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) {
    const content = this.closest('section.overflow-y-auto');
    if (content) content.scrollTop = 120;
  });
  try {
    const client = new QueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        <SettingsPage initialSection="Agent" />
      </QueryClientProvider>,
    );
    view.rerender(
      <QueryClientProvider client={client}>
        <SettingsPage initialSection="连接与授权" agentTab="permissions" />
      </QueryClientProvider>,
    );
    const content = screen.getByRole('heading', { name: '连接与授权' }).closest('section')!;
    await waitFor(() => expect(content.scrollTop).toBe(120));
  } finally {
    scroll.mockRestore();
  }
});

it('exposes an Agent (Cmd+J) trigger in BlogPage desktop header', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BlogPage />
    </QueryClientProvider>,
  );
  const triggers = screen.getAllByRole('button', { name: '打开 Agent 面板' });
  expect(triggers.length).toBeGreaterThanOrEqual(1);
  expect(triggers[0]).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(triggers[0]!);
  await waitFor(() => expect(triggers[0]).toHaveAttribute('aria-expanded', 'true'));
  expect(screen.getByRole('complementary', { name: 'Agent' })).toBeVisible();
});

it('preserves visited settings categories across category switches without unmounting previously opened sections', () => {
  const client = new QueryClient();
  const { container } = render(
    <QueryClientProvider client={client}>
      <SettingsPage initialSection="通用" />
    </QueryClientProvider>,
  );

  const generalHeading = screen.getByRole('heading', { name: '通用' });
  expect(generalHeading).toBeVisible();
  const generalPreferences = screen.getByText('通用偏好');

  // Switch to 数据管理 and back to 通用: the previously visited 通用 section keeps the exact same DOM node.
  fireEvent.click(screen.getByRole('button', { name: '数据管理' }));
  expect(screen.getByRole('heading', { name: '数据管理' })).toBeVisible();
  expect(generalPreferences).not.toBeVisible();
  expect(container.contains(generalPreferences)).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: '通用' }));
  expect(screen.getByText('通用偏好')).toBe(generalPreferences);
  expect(generalPreferences).toBeVisible();
});
