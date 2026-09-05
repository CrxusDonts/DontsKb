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
import { useCallback, useEffect, useRef, useState } from 'react';

import { hasAuthenticatedSession } from '../features/auth/auth-client';
import { LoginPage } from '../features/auth/login-page';
import type { AssetApi } from '../features/assets/asset-api';
import { pendingUploadNavigationMessage } from '../features/assets/pending-upload-warning';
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
  assetApi?: AssetApi | undefined;
  onPendingUploadsChange?: ((pending: boolean) => void) | undefined;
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
  assetApi,
  onPendingUploadsChange,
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
      assetApi={assetApi}
      onPendingUploadsChange={onPendingUploadsChange}
    />
  );
}

interface SessionAuth {
  hasSession(): Promise<boolean>;
}

interface RouterContext {
  sessionAuth: SessionAuth;
  assetApi?: AssetApi | undefined;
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

function historyIndex(state: unknown): number | undefined {
  if (typeof state !== 'object' || state === null || !('__TSR_index' in state)) return undefined;
  return typeof state.__TSR_index === 'number' ? state.__TSR_index : undefined;
}

function usePendingUploadHistoryGuard(enabled: boolean, currentPathname: string) {
  const currentIndexRef = useRef(historyIndex(window.history.state));

  useEffect(() => {
    currentIndexRef.current = historyIndex(window.history.state);
  }, [currentPathname]);

  useEffect(() => {
    if (!enabled) return undefined;
    let restoringBlockedLocation = false;

    const guardHistoryTraversal = (event: PopStateEvent) => {
      const nextIndex = historyIndex(event.state);
      if (restoringBlockedLocation) {
        restoringBlockedLocation = false;
        currentIndexRef.current = nextIndex;
        event.stopImmediatePropagation();
        return;
      }
      if (window.location.pathname === currentPathname) {
        currentIndexRef.current = nextIndex;
        return;
      }
      const currentIndex = currentIndexRef.current;
      if (currentIndex === undefined || nextIndex === undefined) return;
      if (window.confirm(pendingUploadNavigationMessage)) {
        currentIndexRef.current = nextIndex;
        return;
      }

      const rollback = currentIndex - nextIndex;
      if (rollback === 0) return;
      restoringBlockedLocation = true;
      event.stopImmediatePropagation();
      window.history.go(rollback);
    };

    window.addEventListener('popstate', guardHistoryTraversal, { capture: true });
    return () => window.removeEventListener('popstate', guardHistoryTraversal, { capture: true });
  }, [currentPathname, enabled]);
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
  const { assetApi } = documentRoute.useRouteContext();
  const navigate = useNavigate();
  const [hasPendingUploads, setHasPendingUploads] = useState(false);
  usePendingUploadHistoryGuard(hasPendingUploads, `/documents/${documentId}`);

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
      assetApi={assetApi}
      onPendingUploadsChange={setHasPendingUploads}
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
  assetApi,
}: {
  history?: RouterHistory;
  sessionAuth?: SessionAuth;
  assetApi?: AssetApi;
} = {}) {
  return createRouter({
    routeTree,
    context: { sessionAuth, ...(assetApi === undefined ? {} : { assetApi }) },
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
