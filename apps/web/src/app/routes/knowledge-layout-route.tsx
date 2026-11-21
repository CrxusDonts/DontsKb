import { Outlet, useLocation } from '@tanstack/react-router';
import { useMemo } from 'react';
import { DocumentWorkspaceHost } from '../../features/workspace/workspace-content';

/** 知识库首页与文章页共享同一个持久化 WorkspaceShell，切页时侧栏与页面树永不重载。 */
export function KnowledgeLayoutRoute() {
  const pathname = useLocation({ select: location => location.pathname });
  const fallbackChrome = useMemo(
    () => ({
      contentLayout: 'pending' as const,
      documentTitle: pathname === '/all-docs' ? '全部文档' : pathname === '/' ? '首页' : '',
    }),
    [pathname],
  );
  return (
    <DocumentWorkspaceHost fallbackChrome={fallbackChrome}>
      <Outlet />
    </DocumentWorkspaceHost>
  );
}
