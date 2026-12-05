import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MobileNav } from '../../../../src/features/shell/mobile-nav';

it('shows four accessible targets in mobile order (首页 → 收集箱 → Agent → 搜索) with guarded navigation', () => {
  const navigate = vi.fn(),
    search = vi.fn();
  render(<MobileNav active="captures" onNavigate={navigate} onSearch={search} />);
  const nav = screen.getByRole('navigation', { name: '主导航' });
  expect(nav.querySelector('[data-slot="mobile-nav-capsule"]')).toBeInTheDocument();
  expect(nav.querySelector('[data-slot="mobile-nav-search"]')).toBeInTheDocument();
  expect(Array.from(nav.querySelectorAll('a, button')).map(node => node.textContent?.trim())).toEqual([
    '首页',
    '收集箱',
    'Agent',
    '搜索',
  ]);
  expect(within(nav).getAllByRole('link')).toHaveLength(3);
  expect(screen.getByRole('link', { name: '收集箱' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('link', { name: '首页' }));
  expect(navigate).toHaveBeenCalledWith('/');
  fireEvent.click(screen.getByRole('button', { name: '搜索' }));
  expect(search).toHaveBeenCalledOnce();
});

it('shows a subtle dot on 收集箱 when capture count is positive while preserving exact link name', () => {
  const client = new QueryClient();
  client.setQueryData(['captures', 'stats'], { total: 5, pinned: 0, archived: 0, trashed: 0 });
  const { rerender } = render(
    <QueryClientProvider client={client}>
      <MobileNav active="agent" onNavigate={vi.fn()} onSearch={vi.fn()} />
    </QueryClientProvider>,
  );
  const inbox = screen.getByRole('link', { name: '收集箱' });
  expect(inbox.querySelector('[data-capture-dot]')).toBeInTheDocument();

  rerender(
    <QueryClientProvider client={client}>
      <MobileNav active="agent" captureCount={0} onNavigate={vi.fn()} onSearch={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('link', { name: '收集箱' }).querySelector('[data-capture-dot]')).toBeNull();
});

it('shows a subtle attention dot on Agent when cached conversations require attention', () => {
  const client = new QueryClient();
  client.setQueryData(
    ['personal-agent', 'conversations'],
    [{ id: 'c1', title: '会话', attention: [{ kind: 'approval', status: 'pending' }] }],
  );
  const { rerender } = render(
    <QueryClientProvider client={client}>
      <MobileNav active="knowledge" onNavigate={vi.fn()} onSearch={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('link', { name: 'Agent' }).querySelector('[data-agent-attention-dot]')).toBeInTheDocument();

  rerender(
    <QueryClientProvider client={client}>
      <MobileNav active="knowledge" agentHasAttention={false} onNavigate={vi.fn()} onSearch={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('link', { name: 'Agent' }).querySelector('[data-agent-attention-dot]')).toBeNull();
});

it('keeps Agent visible and marks search as current while open', () => {
  render(<MobileNav active="search" onNavigate={vi.fn()} onSearch={vi.fn()} />);
  expect(screen.getByRole('link', { name: 'Agent' })).toBeVisible();
  expect(screen.getAllByRole('link')).toHaveLength(3);
  expect(screen.getByRole('button', { name: '搜索' })).toHaveAttribute('aria-current', 'page');
});
