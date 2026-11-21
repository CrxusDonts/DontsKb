import { Outlet } from '@tanstack/react-router';
import { DocumentWorkspaceHost } from '../../features/workspace/workspace-content';

/** 知识库首页与文章页共享同一个持久化 WorkspaceShell，切页时侧栏与页面树永不重载。 */
export function KnowledgeLayoutRoute() {
  return (
    <DocumentWorkspaceHost>
      <Outlet />
    </DocumentWorkspaceHost>
  );
}
