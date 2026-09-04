import { Outlet, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { createBlockId, createEmptyDocument } from '@dontskb/editor';
import { useState } from 'react';

import { DocumentEditor } from '../features/editor/document-editor';
import { WorkspaceShell } from '../features/workspace/workspace-shell';

export function DocumentWorkspace() {
  const [content, setContent] = useState(() => createEmptyDocument(createBlockId()));

  return <WorkspaceShell editor={<DocumentEditor content={content} onChange={setContent} />} />;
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
