import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentRoutePending, RouteShellSkeleton } from '../../../src/app/route-shell-skeleton';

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
    expect(status.textContent).toContain('DontsKb');
  });

  it('侧栏折叠偏好为 true 时不再渲染侧栏占位', () => {
    window.localStorage.setItem('dontskb:shell-sidebar-collapsed', 'true');
    render(<RouteShellSkeleton variant="document" label="正在载入文档…" />);
    const status = screen.getByRole('status', { name: '正在载入文档…' });
    expect(status.textContent).not.toContain('DontsKb');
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
});
