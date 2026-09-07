import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  createBrowserHistory,
  redirect,
  type RouterHistory,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import { createEmptyDocument } from '@dontskb/editor';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { authSession } from '../features/auth/auth-client';
import type { AuthSession } from '../features/auth/auth-session';
import { SessionBoundary, useLogoutDeparture } from '../features/auth/logout-button';
import { LoginPage } from '../features/auth/login-page';
import type { AssetApi } from '../features/assets/asset-api';
import { pendingUploadNavigationMessage } from '../features/assets/pending-upload-warning';
import { DocumentPage } from '../features/documents/document-page';
import type { DraftStore } from '../features/documents/draft-store';
import { type DocumentApi, useDocumentApi } from '../features/documents/use-document';
import type { DocumentVersionApi } from '../features/documents/use-document-versions';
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
  createPageError?: string | null | undefined;
  targetBlockId?: string | undefined;
  blockNavigationToken?: string | undefined;
  searchQuery?: string | undefined;
  onSearchQueryChange?: ((query: string | undefined) => void) | undefined;
  searchApi?: DocumentSearchApi | undefined;
  assetApi?: AssetApi | undefined;
  onPendingUploadsChange?: ((pending: boolean) => void) | undefined;
  versionApi?: DocumentVersionApi | undefined;
  onDepartureCheckpointChange?: ((checkpoint: (() => Promise<void>) | undefined) => void) | undefined;
  onTrashed?: (() => void) | undefined;
}

export function DocumentWorkspace({
  documentId,
  api,
  drafts,
  onOpenDocument,
  onCreatePage,
  createPageBusy,
  createPageError,
  targetBlockId,
  blockNavigationToken,
  searchQuery,
  onSearchQueryChange,
  searchApi,
  assetApi,
  onPendingUploadsChange,
  versionApi,
  onDepartureCheckpointChange,
  onTrashed,
}: DocumentWorkspaceProps) {
  return (
    <DocumentPage
      documentId={documentId}
      api={api}
      drafts={drafts}
      onOpenDocument={onOpenDocument}
      onCreatePage={onCreatePage}
      createPageBusy={createPageBusy}
      createPageError={createPageError}
      targetBlockId={targetBlockId}
      blockNavigationToken={blockNavigationToken}
      searchQuery={searchQuery}
      onSearchQueryChange={onSearchQueryChange}
      searchApi={searchApi}
      assetApi={assetApi}
      onPendingUploadsChange={onPendingUploadsChange}
      versionApi={versionApi}
      onDepartureCheckpointChange={onDepartureCheckpointChange}
      onTrashed={onTrashed}
    />
  );
}

type SessionAuth = Pick<AuthSession, 'hasSession'> & Partial<Pick<AuthSession, 'logout' | 'subscribe'>>;

interface RouterContext {
  sessionAuth: SessionAuth;
  registerHistoryGuard: (guard: (event: PopStateEvent) => void) => () => void;
  assetApi?: AssetApi | undefined;
  documentApi?: DocumentApi | undefined;
  versionApi?: DocumentVersionApi | undefined;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: SessionRoot,
  errorComponent: SessionError,
});

function SessionRoot() {
  const { sessionAuth } = rootRoute.useRouteContext();
  return <SessionBoundary session={sessionAuth}><Outlet /></SessionBoundary>;
}

function SessionError({ error }: { error: Error }) {
  const appRouter = useRouter();
  return <main className="login-page"><section className="login-panel"><p role="alert">{error.message}</p><button type="button" onClick={() => void appRouter.invalidate()}>重试</button><a href="/login">返回登录</a></section></main>;
}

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

function useDocumentHistoryDepartureGuard({
  hasPendingUploads,
  currentPathname,
  getCheckpoint,
  registerHistoryGuard,
}: {
  hasPendingUploads: boolean;
  currentPathname: string;
  getCheckpoint: () => (() => Promise<void>) | undefined;
  registerHistoryGuard: RouterContext['registerHistoryGuard'];
}) {
  const currentIndexRef = useRef(historyIndex(window.history.state));

  useEffect(() => {
    currentIndexRef.current = historyIndex(window.history.state);
  }, [currentPathname]);

  useEffect(() => {
    let restoration: { resumeDelta: number; checkpoint?: () => Promise<void> } | undefined;
    let resumingAcceptedLocation = false;

    const guardHistoryTraversal = (event: PopStateEvent) => {
      const nextIndex = historyIndex(event.state);
      if (resumingAcceptedLocation) {
        resumingAcceptedLocation = false;
        currentIndexRef.current = nextIndex;
        return;
      }
      if (restoration !== undefined) {
        const restored = restoration;
        restoration = undefined;
        currentIndexRef.current = nextIndex;
        event.stopImmediatePropagation();
        if (restored.checkpoint !== undefined) {
          void restored.checkpoint().finally(() => {
            resumingAcceptedLocation = true;
            window.history.go(restored.resumeDelta);
          });
        }
        return;
      }
      if (window.location.pathname === currentPathname) {
        currentIndexRef.current = nextIndex;
        return;
      }
      const currentIndex = currentIndexRef.current;
      if (currentIndex === undefined || nextIndex === undefined) return;
      if (hasPendingUploads && !window.confirm(pendingUploadNavigationMessage)) {
        const rollback = currentIndex - nextIndex;
        if (rollback === 0) return;
        restoration = { resumeDelta: 0 };
        event.stopImmediatePropagation();
        window.history.go(rollback);
        return;
      }

      const checkpoint = getCheckpoint();
      if (checkpoint === undefined) {
        currentIndexRef.current = nextIndex;
        return;
      }
      const rollback = currentIndex - nextIndex;
      if (rollback === 0) return;
      restoration = { resumeDelta: nextIndex - currentIndex, checkpoint };
      event.stopImmediatePropagation();
      window.history.go(rollback);
    };

    return registerHistoryGuard(guardHistoryTraversal);
  }, [currentPathname, getCheckpoint, hasPendingUploads, registerHistoryGuard]);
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
    title: '未命名页面',
    content: createEmptyDocument(crypto.randomUUID()),
    parentId,
  });
  queryClient.setQueryData(['document', document.id], document);
  await queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
  await navigate(document.id);
}

function useCreatePage(providedApi?: DocumentApi) {
  const api = useDocumentApi(providedApi);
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
      setError('创建页面失败，请重试。');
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
  const { documentApi } = workspaceRoute.useRouteContext();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  const { q } = workspaceRoute.useSearch();
  const navigate = useNavigate();
  return (
    <WorkspaceShell
      documentTitle="工作区"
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
      createPageError={error}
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
  const { assetApi, documentApi, versionApi, registerHistoryGuard } = documentRoute.useRouteContext();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  const navigate = useNavigate();
  const [hasPendingUploads, setHasPendingUploads] = useState(false);
  const departureCheckpointRef = useRef<(() => Promise<void>) | undefined>(undefined);
  const getDepartureCheckpoint = useCallback(() => departureCheckpointRef.current, []);
  const registerLogoutDeparture = useLogoutDeparture();
  useEffect(() => registerLogoutDeparture(async () => {
    if (hasPendingUploads && !window.confirm(pendingUploadNavigationMessage)) return false;
    await departureCheckpointRef.current?.();
    return true;
  }), [hasPendingUploads, registerLogoutDeparture]);
  const registerDepartureCheckpoint = useCallback((checkpoint: (() => Promise<void>) | undefined) => {
    departureCheckpointRef.current = checkpoint;
  }, []);
  useDocumentHistoryDepartureGuard({
    hasPendingUploads,
    currentPathname: `/documents/${documentId}`,
    getCheckpoint: getDepartureCheckpoint,
    registerHistoryGuard,
  });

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
      createPageError={error}
      assetApi={assetApi}
      onPendingUploadsChange={setHasPendingUploads}
      versionApi={versionApi}
      onDepartureCheckpointChange={registerDepartureCheckpoint}
      onTrashed={() => {
        void navigate({ to: '/' });
      }}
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
  sessionAuth = authSession,
  assetApi,
  documentApi,
  versionApi,
}: {
  // Browser history must be constructed after our traversal dispatcher.
  history?: RouterHistory | (() => RouterHistory);
  sessionAuth?: SessionAuth;
  assetApi?: AssetApi;
  documentApi?: DocumentApi;
  versionApi?: DocumentVersionApi;
} = {}) {
  let historyGuard: ((event: PopStateEvent) => void) | undefined;
  const dispatchHistoryGuard = (event: PopStateEvent) => historyGuard?.(event);
  // Native Window popstate listeners run in registration order, with a
  // microtask checkpoint between callbacks. Register before TanStack can
  // start loading a route and unmount the departing document.
  window.addEventListener('popstate', dispatchHistoryGuard, { capture: true });
  const routerHistory = typeof history === 'function' ? history() : history ?? createBrowserHistory();
  const destroyHistory = routerHistory.destroy;
  routerHistory.destroy = () => {
    historyGuard = undefined;
    window.removeEventListener('popstate', dispatchHistoryGuard, { capture: true });
    destroyHistory();
  };
  return createRouter({
    routeTree,
    context: {
      sessionAuth,
      registerHistoryGuard: (guard) => {
        historyGuard = guard;
        return () => {
          if (historyGuard === guard) historyGuard = undefined;
        };
      },
      ...(assetApi === undefined ? {} : { assetApi }),
      ...(documentApi === undefined ? {} : { documentApi }),
      ...(versionApi === undefined ? {} : { versionApi }),
    },
    history: routerHistory,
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
