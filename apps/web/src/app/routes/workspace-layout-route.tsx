import { Outlet, useLocation } from '@tanstack/react-router';
import { useMemo } from 'react';
import { DocumentWorkspaceHost } from '../../features/workspace/workspace-content';

/** 全部工作区路由共享同一个持久化 WorkspaceShell，切模块与切页时侧栏永不重载。 */
export function WorkspaceLayoutRoute() {
  const pathname = useLocation({ select: location => location.pathname });
  const fallbackChrome = useMemo(() => {
    if (pathname.startsWith('/captures')) {
      return { contentLayout: 'pending' as const, pendingArea: 'captures' as const, documentTitle: '收集箱' };
    }
    if (pathname.startsWith('/agent')) {
      return { contentLayout: 'pending' as const, pendingArea: 'agent' as const, documentTitle: 'Agent' };
    }
    if (pathname.startsWith('/publishing')) {
      return { contentLayout: 'pending' as const, pendingArea: 'blog' as const, documentTitle: '博客管理' };
    }
    if (pathname.startsWith('/settings')) {
      return { contentLayout: 'pending' as const, pendingArea: 'settings' as const, documentTitle: '设置' };
    }
    return {
      contentLayout: 'pending' as const,
      pendingArea: 'knowledge' as const,
      documentTitle: pathname === '/all-docs' ? '全部文档' : pathname === '/' ? '首页' : '',
    };
  }, [pathname]);
  return (
    <DocumentWorkspaceHost fallbackChrome={fallbackChrome}>
      <Outlet />
    </DocumentWorkspaceHost>
  );
}
