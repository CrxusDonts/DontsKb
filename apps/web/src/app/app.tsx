import { Outlet, createRootRoute, createRoute, createRouter, useNavigate } from '@tanstack/react-router';

import { DocumentPage } from '../features/documents/document-page';
import type { DraftStore } from '../features/documents/draft-store';
import type { DocumentApi } from '../features/documents/use-document';

interface DocumentWorkspaceProps {
  documentId: string;
  api?: DocumentApi;
  drafts?: DraftStore;
  onOpenDocument?: (documentId: string) => void;
}

export function DocumentWorkspace({ documentId, api, drafts, onOpenDocument }: DocumentWorkspaceProps) {
  return (
    <DocumentPage
      documentId={documentId}
      api={api}
      drafts={drafts}
      onOpenDocument={onOpenDocument}
    />
  );
}

const rootRoute = createRootRoute({ component: Outlet });
const documentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/documents/$documentId',
  component: DocumentRoute,
});

function DocumentRoute() {
  const { documentId } = documentRoute.useParams();
  const navigate = useNavigate();

  return (
    <DocumentWorkspace
      documentId={documentId}
      onOpenDocument={(nextDocumentId) => {
        void navigate({ to: '/documents/$documentId', params: { documentId: nextDocumentId } });
      }}
    />
  );
}

const routeTree = rootRoute.addChildren([documentRoute]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
