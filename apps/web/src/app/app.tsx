import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
  useLocation,
  useNavigate,
} from '@tanstack/react-router';
import { createEmptyDocument } from '@dontskb/editor';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { hasAuthenticatedSession } from '../features/auth/auth-client';
import { LoginPage } from '../features/auth/login-page';
import { DocumentPage } from '../features/documents/document-page';
import type { DraftStore } from '../features/documents/draft-store';
import { type DocumentApi, useDocumentApi } from '../features/documents/use-document';
import type { DocumentSearchApi } from '../features/search/use-document-search';
import { WorkspaceShell } from '../features/workspace/workspace-shell';
import { documentTreeQueryKey } from '../features/workspace/use-document-tree';

interface DocumentWorkspaceProps {
  documentId: string;
  api?: DocumentApi;
  drafts?: DraftStore;
  onOpenDocument?: (documentId: string, blockId?: string) => void;
  onCreatePage?: (parentId: string | null) => void;
  createPageBusy?: boolean;
  targetBlockId?: string | undefined;
  blockNavigationToken?: string | undefined;
  searchQuery?: string | undefined;
  onSearchQueryChange?: ((query: string | undefined) => void) | undefined;
  searchApi?: DocumentSearchApi | undefined;
}

export function DocumentWorkspace({
  documentId,
  api,
  drafts,
  onOpenDocument,
  onCreatePage,
  createPageBusy,
  targetBlockId,
  blockNavigationToken,
  searchQuery,
  onSearchQueryChange,
  searchApi,
}: DocumentWorkspaceProps) {
  return (
    <DocumentPage
      documentId={documentId}
      api={api}
      drafts={drafts}
      onOpenDocument={onOpenDocument}
      onCreatePage={onCreatePage}
      createPageBusy={createPageBusy}
      targetBlockId={targetBlockId}
      blockNavigationToken={blockNavigationToken}
      searchQuery={searchQuery}
      onSearchQueryChange={onSearchQueryChange}
      searchApi={searchApi}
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

export async function createPage({
  api,
  queryClient,
  parentId,
  navigate,
}: {
  api: Pick<DocumentApi, 'createDocument'>;
  queryClient: QueryClient;
  parentId: string | null;
  navigate: (documentId: string) => Promise<void>;
}) {
  const document = await api.createDocument({
    title: 'Untitled',
    content: createEmptyDocument(crypto.randomUUID()),
    parentId,
  });
  await queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
  await navigate(document.id);
}

function useCreatePage() {
  const api = useDocumentApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createNewPage = useCallback(async (parentId: string | null) => {
    if (creating) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      await createPage({
        api,
        queryClient,
        parentId,
        navigate: async (documentId) => {
          await navigate({ to: '/documents/$documentId', params: { documentId } });
        },
      });
    } catch {
      setError('Unable to create a new page.');
    } finally {
      setCreating(false);
    }
  }, [api, creating, navigate, queryClient]);

  return { api, creating, createPage: createNewPage, error };
}

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
  }),
  component: WorkspaceRoute,
});

function WorkspaceRoute() {
  const { api, creating, createPage, error } = useCreatePage();
  const { q } = workspaceRoute.useSearch();
  const navigate = useNavigate();
  return (
    <WorkspaceShell
      documentTitle="Workspace"
      api={api}
      searchQuery={q}
      onSearchQueryChange={(query) => {
        void navigate({
          to: '/',
          search: query === undefined ? {} : { q: query },
          replace: true,
          resetScroll: false,
        });
      }}
      onOpenDocument={(documentId, blockId) => navigate({
        to: '/documents/$documentId',
        params: { documentId },
        search: blockId === undefined ? {} : { block: blockId },
        state: blockId === undefined ? {} : { blockNavigationToken: crypto.randomUUID() },
        resetScroll: blockId === undefined,
      })}
      onCreatePage={(parentId) => void createPage(parentId)}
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
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.block === 'string' && search.block.length > 0
      ? { block: search.block }
      : {}),
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
  }),
  component: DocumentRoute,
});

function DocumentRoute() {
  const { documentId } = documentRoute.useParams();
  const { block, q } = documentRoute.useSearch();
  const blockNavigationToken = useLocation({ select: (location) => location.state.blockNavigationToken });
  const { api, creating, createPage } = useCreatePage();
  const navigate = useNavigate();

  return (
    <DocumentWorkspace
      documentId={documentId}
      api={api}
      targetBlockId={block}
      blockNavigationToken={blockNavigationToken}
      searchQuery={q}
      onSearchQueryChange={(query) => {
        void navigate({
          to: '/documents/$documentId',
          params: { documentId },
          search: {
            ...(block === undefined ? {} : { block }),
            ...(query === undefined ? {} : { q: query }),
          },
          replace: true,
          state: (state) => state,
          resetScroll: false,
        });
      }}
      onOpenDocument={(nextDocumentId, blockId) => {
        void navigate({
          to: '/documents/$documentId',
          params: { documentId: nextDocumentId },
          search: blockId === undefined ? {} : { block: blockId },
          state: blockId === undefined ? {} : { blockNavigationToken: crypto.randomUUID() },
          resetScroll: blockId === undefined,
        });
      }}
      onCreatePage={(parentId) => void createPage(parentId)}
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
  interface HistoryState {
    blockNavigationToken?: string | undefined;
  }

  interface Register {
    router: typeof router;
  }
}
