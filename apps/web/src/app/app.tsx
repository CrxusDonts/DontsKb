import { Outlet, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';

import { WorkspaceShell } from '../features/workspace/workspace-shell';

function DocumentWorkspace() {
  return <WorkspaceShell editor={<div aria-label="Document editor" contentEditable suppressContentEditableWarning />} />;
}

const rootRoute = createRootRoute({ component: Outlet });
const documentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/documents/$documentId',
  component: DocumentWorkspace,
});

const routeTree = rootRoute.addChildren([documentRoute]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
