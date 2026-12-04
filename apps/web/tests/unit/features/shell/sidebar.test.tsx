import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SessionBoundary } from '../../../../src/features/auth/logout-button';
import { AccountMenu } from '../../../../src/features/shell/account-menu';
import { AreaNav } from '../../../../src/features/shell/area-nav';
import { KnowledgeSidebar } from '../../../../src/features/shell/knowledge-sidebar';
import { Sidebar } from '../../../../src/features/shell/sidebar';

const mocks = vi.hoisted(() => ({ navigation: vi.fn() }));
vi.mock('../../../../src/features/navigation/use-document-navigation', () => ({
  useDocumentNavigation: mocks.navigation,
}));
function QueryWrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  mocks.navigation.mockReturnValue({ favorites: [], error: null, retry: vi.fn() });
});

it.each([null, undefined])('omits the separator and scroll region when context is %s', context => {
  const view = render(
    <Sidebar
      active="settings"
      onNavigate={vi.fn()}
      onOpenCommandPalette={vi.fn()}
      context={context}
      account={<p>账户</p>}
    />,
    { wrapper: QueryWrapper },
  );
  expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  expect(view.container.querySelector('.overflow-y-auto')).toBeNull();
});

it('renders ordered primary links, one active area and keeps settings outside main nav', () => {
  render(<AreaNav active="captures" onNavigate={vi.fn()} />);
  expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual(['首页', '收集箱', 'Agent']);
  expect(screen.getByRole('link', { name: '收集箱' })).toHaveAttribute('aria-current', 'page');
  expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(screen.queryByRole('link', { name: '设置' })).not.toBeInTheDocument();
});
it('keeps Agent visible, supports homeActive={false} and leaves settings outside primary nav', () => {
  const { rerender } = render(<AreaNav active="settings" onNavigate={vi.fn()} />);
  expect(screen.getByRole('link', { name: 'Agent' })).toBeVisible();
  expect(document.querySelector('[aria-current]')).toBeNull();
  rerender(<AreaNav active="knowledge" homeActive={false} onNavigate={vi.fn()} />);
  expect(screen.getByRole('link', { name: '首页' })).not.toHaveAttribute('aria-current');
});
it('shows optional capture count while keeping the captures link accessible name exact', () => {
  const { rerender } = render(<AreaNav active="knowledge" onNavigate={vi.fn()} />);
  expect(screen.getByRole('link', { name: '收集箱' }).textContent).toBe('收集箱');
  rerender(<AreaNav active="knowledge" captureCount={6} onNavigate={vi.fn()} />);
  const capturesLink = screen.getByRole('link', { name: '收集箱' });
  expect(capturesLink).toHaveTextContent('6');
});
it('routes plain clicks through the supplied guard and preserves modified clicks', () => {
  const navigate = vi.fn();
  render(<AreaNav active="knowledge" onNavigate={navigate} />);
  const link = screen.getByRole('link', { name: '收集箱' });
  expect(fireEvent.click(link)).toBe(false);
  expect(navigate).toHaveBeenCalledWith('/captures');
  navigate.mockClear();
  for (const modifier of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) {
    expect(fireEvent.click(link, { [modifier]: true })).toBe(true);
  }
  expect(navigate).not.toHaveBeenCalled();
});
it('opens command palette and collapses, with context between navigation and account', async () => {
  const search = vi.fn(),
    collapse = vi.fn();
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <Sidebar
        active="knowledge"
        onNavigate={vi.fn()}
        onOpenCommandPalette={search}
        onToggleCollapsed={collapse}
        context={<p>上下文</p>}
        account={<p>账户</p>}
      />
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: '搜索或执行命令' }));
  await userEvent.click(screen.getByRole('button', { name: '折叠侧栏' }));
  expect(search).toHaveBeenCalledOnce();
  expect(collapse).toHaveBeenCalledOnce();
  expect(
    screen.getByText('上下文').compareDocumentPosition(screen.getByText('账户')) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <Sidebar active="knowledge" onNavigate={vi.fn()} onOpenCommandPalette={search} account={null} />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('button', { name: '折叠侧栏' })).not.toBeInTheDocument();
});
it('offers all account actions, danger logout and restores focus after Escape', async () => {
  const settings = vi.fn(),
    trash = vi.fn(),
    shortcuts = vi.fn();
  const session = { hasSession: async () => true, logout: vi.fn(async () => ({ remoteRevoked: true })) };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={session}>
        <AccountMenu displayName="Donts" onSettings={settings} onOpenTrash={trash} onOpenShortcuts={shortcuts} />
      </SessionBoundary>
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: '账户与设置' });
  await userEvent.click(trigger);
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
    '设置',
    '回收站',
    '键盘快捷键⌘/',
    '退出登录',
  ]);
  expect(screen.getByRole('menuitem', { name: '退出登录' })).toHaveAttribute('data-tone', 'danger');
  await userEvent.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
  for (const [name, callback] of [
    ['设置', settings],
    ['回收站', trash],
    ['键盘快捷键', shortcuts],
  ] as const) {
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', { name: new RegExp(name) }));
    expect(callback).toHaveBeenCalledOnce();
  }
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole('menuitem', { name: '退出登录' }));
  expect(await screen.findByText('已退出登录。')).toBeInTheDocument();
  expect(session.logout).toHaveBeenCalledOnce();
});
it('renders bottom dock utility links outside main nav, theme toggle, quick capture action, and highlights active dock entry', async () => {
  const navigate = vi.fn();
  const quickCapture = vi.fn();
  const view = render(
    <Sidebar
      active="blog"
      onNavigate={navigate}
      onOpenCommandPalette={vi.fn()}
      onQuickCapture={quickCapture}
      account={<p>账户</p>}
    />,
    { wrapper: QueryWrapper },
  );
  const mainNav = screen.getByRole('navigation', { name: '主导航' });
  expect(
    within(mainNav)
      .getAllByRole('link')
      .map(link => link.textContent),
  ).toEqual(['首页', '收集箱', 'Agent']);
  expect(within(mainNav).queryByRole('link', { name: '博客管理' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: '博客管理' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: '设置' })).toHaveAttribute('href', '/settings');
  expect(screen.getByRole('button', { name: /切换主题/ })).toBeInTheDocument();
  const quickCaptureBtn = screen.getByRole('button', { name: '快速收集' });
  expect(quickCaptureBtn).toBeInTheDocument();
  await userEvent.click(quickCaptureBtn);
  expect(quickCapture).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole('link', { name: '设置' }));
  expect(navigate).toHaveBeenCalledWith('/settings');
  view.rerender(
    <Sidebar
      active="settings"
      settingsHref="/settings?returnTo=%2F"
      onNavigate={navigate}
      onOpenCommandPalette={vi.fn()}
      account={<p>账户</p>}
    />,
  );
  expect(screen.getByRole('link', { name: '设置' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: '设置' })).toHaveAttribute('href', '/settings?returnTo=%2F');
  await userEvent.click(screen.getByRole('button', { name: '快速收集' }));
  expect(navigate).toHaveBeenCalledWith('/captures');
});

it('renders favorites and pages without duplicating Home and forwards creation errors and busy state', async () => {
  const navigate = vi.fn(),
    create = vi.fn();
  mocks.navigation.mockReturnValue({ favorites: [{ documentId: 'fav', title: '写作计划' }], error: null });
  const view = render(
    <KnowledgeSidebar isHome currentDocumentId="fav" workspaceId="owner" onNavigate={navigate} onCreatePage={create} />,
    { wrapper: QueryWrapper },
  );
  expect(screen.queryByRole('link', { name: '首页' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '星标置顶' })).toBeVisible();
  expect(screen.getByRole('button', { name: '写作计划' })).toHaveAttribute('aria-current', 'page');
  await userEvent.click(screen.getByRole('button', { name: '新建页面' }));
  expect(create).toHaveBeenCalledWith(null);
  view.rerender(
    <KnowledgeSidebar
      isHome={false}
      workspaceId="owner"
      onNavigate={navigate}
      onCreatePage={create}
      createPageBusy
      createPageError="创建失败"
    />,
  );
  expect(screen.getByRole('button', { name: '新建页面' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('创建失败');
});
it('hides empty favorites and renders a muted retry on failure', async () => {
  const retry = vi.fn();
  const view = render(<KnowledgeSidebar isHome onNavigate={vi.fn()} workspaceId="owner" />, { wrapper: QueryWrapper });
  expect(screen.queryByRole('region', { name: '收藏页面' })).not.toBeInTheDocument();
  mocks.navigation.mockReturnValue({ favorites: [], error: 'offline', retry });
  view.rerender(<KnowledgeSidebar isHome onNavigate={vi.fn()} workspaceId="owner" />);
  const group = screen.getByRole('region', { name: '收藏页面' });
  expect(group).toHaveTextContent('收藏暂时无法加载');
  expect(within(group).getByRole('alert')).toHaveClass('text-kb-fg-muted');
  await userEvent.click(within(group).getByRole('button', { name: '重试' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('navigates to all-docs and expands collapsible workspace tags in KnowledgeSidebar', async () => {
  const navigate = vi.fn();
  const tagsApi = {
    listWorkspaceTags: vi.fn(async () => [{ id: 't-1', name: '设计', normalizedName: '设计' }]),
    listDocumentTags: vi.fn(async () => []),
    replaceDocumentTags: vi.fn(async () => []),
  };
  render(<KnowledgeSidebar isHome={false} workspaceId="owner" tagsApi={tagsApi} onNavigate={navigate} />, {
    wrapper: QueryWrapper,
  });

  await userEvent.click(screen.getByRole('link', { name: '全部文档' }));
  expect(navigate).toHaveBeenCalledWith('/all-docs');

  const tagsToggle = screen.getByRole('button', { name: '标签' });
  expect(tagsToggle).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(tagsToggle);
  expect(tagsToggle).toHaveAttribute('aria-expanded', 'true');

  const tagLink = await screen.findByRole('link', { name: '设计' });
  await userEvent.click(tagLink);
  expect(navigate).toHaveBeenCalledWith('/all-docs?tag=%E8%AE%BE%E8%AE%A1');
});
