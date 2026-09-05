import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
  useNavigate,
} from '@tanstack/react-router';
import { createEmptyDocument } from '@dontskb/editor';
import { useCallback, useState } from 'react';

import { hasAuthenticatedSession } from '../features/auth/auth-client';
import { LoginPage } from '../features/auth/login-page';
import { DocumentPage } from '../features/documents/document-page';
import type { DraftStore } from '../features/documents/draft-store';
import { type DocumentApi, useDocumentApi } from '../features/documents/use-document';
import { WorkspaceShell } from '../features/workspace/workspace-shell';

interface DocumentWorkspaceProps {
  documentId: string;
  api?: DocumentApi;
  drafts?: DraftStore;
  onOpenDocument?: (documentId: string) => void;
  onCreatePage?: () => void;
  createPageBusy?: boolean;
}

export function DocumentWorkspace({
  documentId,
  api,
  drafts,
  onOpenDocument,
  onCreatePage,
  createPageBusy,
}: DocumentWorkspaceProps) {
  return (
    <DocumentPage
      documentId={documentId}
      api={api}
      drafts={drafts}
      onOpenDocument={onOpenDocument}
      onCreatePage={onCreatePage}
      createPageBusy={createPageBusy}
    />
  );
}

interface SessionAuth {
  hasSession(): Promise<boolean>;
}

interface RouterContext {
  sessionAuth: SessionAuth;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Outlet });

function requireSession({ context, location }: { context: RouterContext; location: { href: string } }) {
  return context.sessionAuth.hasSession().then((hasSession) => {
    if (!hasSession) {
      throw redirect({
        to: '/login',
        search: { redirect: location.href },
      });
    }
  });
}

function useCreatePage() {
  const api = useDocumentApi();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createPage = useCallback(async () => {
    if (creating) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const document = await api.createDocument({
        title: 'Untitled',
        content: createEmptyDocument(crypto.randomUUID()),
      });
      await navigate({ to: '/documents/$documentId', params: { documentId: document.id } });
    } catch {
      setError('Unable to create a new page.');
    } finally {
      setCreating(false);
    }
  }, [api, creating, navigate]);

  return { api, creating, createPage, error };
}

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: requireSession,
  component: WorkspaceRoute,
});

function WorkspaceRoute() {
  const { creating, createPage, error } = useCreatePage();
  return (
    <WorkspaceShell
      documentTitle="Workspace"
      onCreatePage={() => void createPage()}
      createPageBusy={creating}
      editor={error === null
        ? <p className="document-loading">选择左侧的新建按钮开始写作。</p>
        : <p role="alert">{error}</p>}
    />
  );
}

const documentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/documents/$documentId',
  beforeLoad: requireSession,
  component: DocumentRoute,
});

function DocumentRoute() {
  const { documentId } = documentRoute.useParams();
  const { api, creating, createPage } = useCreatePage();

  return (
    <DocumentWorkspace
      documentId={documentId}
      api={api}
      onOpenDocument={(nextDocumentId) => {
        void router.navigate({ to: '/documents/$documentId', params: { documentId: nextDocumentId } });
      }}
      onCreatePage={() => void createPage()}
      createPageBusy={creating}
    />
  );
}

interface LoginSearch {
  redirect?: string;
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): LoginSearch =>
    typeof search.redirect === 'string' ? { redirect: search.redirect } : {},
  component: LoginRoute,
});

function LoginRoute() {
  const { redirect: redirectTo } = loginRoute.useSearch();
  return <LoginPage {...(redirectTo === undefined ? {} : { redirectTo })} />;
}

const routeTree = rootRoute.addChildren([workspaceRoute, documentRoute, loginRoute]);

export function createAppRouter({
  history,
  sessionAuth = { hasSession: hasAuthenticatedSession },
}: {
  history?: RouterHistory;
  sessionAuth?: SessionAuth;
} = {}) {
  return createRouter({
    routeTree,
    context: { sessionAuth },
    ...(history === undefined ? {} : { history }),
  });
}

export const router = createAppRouter();

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
