import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentRoutePending, KnowledgeRoutePending, RouteShellSkeleton } from '../../../src/app/route-shell-skeleton';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('RouteShellSkeleton', () => {
  it('默认保留 232px 侧栏骨架并声明忙态状态', () => {
    render(<RouteShellSkeleton variant="home" label="正在载入首页…" />);
    const status = screen.getByRole('status', { name: '正在载入首页…' });
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status.textContent).toContain('DontsApp');
  });

  it('侧栏折叠偏好为 true 时不再渲染侧栏占位', () => {
    window.localStorage.setItem('dontskb:shell-sidebar-collapsed', 'true');
    render(<RouteShellSkeleton variant="document" label="正在载入文档…" />);
    const status = screen.getByRole('status', { name: '正在载入文档…' });
    expect(status.textContent).not.toContain('DontsApp');
  });

  it('AgentRoutePending 根据 URL 是否带会话参数切换 Hero 或对话骨架', () => {
    window.history.replaceState(null, '', '/agent');
    render(<AgentRoutePending />);
    expect(screen.getByRole('status', { name: '正在载入 Agent…' })).toBeInTheDocument();

    cleanup();
    window.history.replaceState(null, '', '/agent?c=conv-123');
    render(<AgentRoutePending />);
    expect(screen.getByRole('status', { name: '正在载入对话…' })).toBeInTheDocument();
  });

  it('KnowledgeRoutePending 与 AgentRoutePending 在 Router 上下文中优先读取路由器位置并跳过桌面顶栏', async () => {
    window.history.replaceState(null, '', '/');
    const root = createRootRoute();
    const allDocs = createRoute({
      getParentRoute: () => root,
      path: '/all-docs',
      component: KnowledgeRoutePending,
    });
    const agent = createRoute({
      getParentRoute: () => root,
      path: '/agent',
      component: AgentRoutePending,
    });
    const router = createRouter({
      routeTree: root.addChildren([allDocs, agent]),
      history: createMemoryHistory({ initialEntries: ['/all-docs'] }),
    });
    try {
      render(<RouterProvider router={router} />);
      expect(await screen.findByRole('status', { name: '正在载入全部文档…' })).toBeInTheDocument();

      await router.navigate({ href: '/agent?c=conv-99' });
      expect(await screen.findByRole('status', { name: '正在载入对话…' })).toBeInTheDocument();
    } finally {
      router.history.destroy();
    }

    cleanup();
    const { container: settingsContainer } = render(<RouteShellSkeleton variant="settings" label="正在载入设置…" />);
    expect(settingsContainer.querySelector('[data-route-skeleton-topbar]')).toHaveClass('md:hidden');

    cleanup();
    const { container: homeContainer } = render(<RouteShellSkeleton variant="home" label="正在载入首页…" />);
    expect(homeContainer.querySelector('[data-route-skeleton-topbar]')).not.toHaveClass('md:hidden');

    cleanup();
    const { container: capturesContainer } = render(<RouteShellSkeleton variant="captures" label="正在载入收集箱…" />);
    expect(capturesContainer.querySelector('[data-route-skeleton-topbar]')).not.toHaveClass('md:hidden');
  });
});
