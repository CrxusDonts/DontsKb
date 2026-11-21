import { Button } from '@dontskb/ui/kit/button';
import {
  createBrowserHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  type RouterHistory,
  redirect,
  useLocation,
  useRouter,
} from '@tanstack/react-router';
import { lazy, Suspense, useEffect } from 'react';
import type { AssetApi } from '../features/assets/asset-api';
import { authSession } from '../features/auth/auth-client';
import type { AuthSession } from '../features/auth/auth-session';
import { AuthorizeDevicePage } from '../features/auth/authorize-device-page';
import { LoginPage } from '../features/auth/login-page';
import { SessionBoundary } from '../features/auth/logout-button';
import type { CaptureApi, CaptureFilters } from '../features/captures/capture-api';
import { captureFiltersFromState, filtersFromSearch } from '../features/captures/listing/capture-filter-model';
import type { DocumentDepartureGuard } from '../features/documents/editing/document-departure';
import type { DraftStore } from '../features/documents/editing/draft-store';
import type { DocumentVersionApi } from '../features/documents/history/use-document-versions';
import type { DocumentApi } from '../features/documents/use-document';
import { FavoriteUndoNotice } from '../features/navigation/favorite-undo-notice';
import { agentSearch } from '../features/personal-agent/conversation/conversation-location';
import type { DocumentSearchApi } from '../features/search/use-document-search';
import { parseSettingsSearch } from '../features/settings/settings-search';
import { parseToolSearch } from '../features/tool-plugin/protocol';
import { getPlatform } from '../platform/runtime';
import { LoadingPlaceholder } from '../ui/loading-placeholder';
import { clearNotifications, NotificationViewport } from '../ui/notifications';
import { PreferencesBoundary } from './preferences-boundary';
import { loadAllDocsRoute, loadDocumentRoute, loadWorkspaceRoute } from './route-preload';
import {
  AgentRoutePending,
  AllDocsInlinePending,
  BlogRoutePending,
  CapturesRoutePending,
  DocumentRoutePending,
  HomeInlinePending,
  HomeRoutePending,
  KnowledgeRoutePending,
  SettingsRoutePending,
} from './route-shell-skeleton';

export { createPage } from '../features/documents/creation/use-create-page';

const LazyDocumentPage = lazy(() =>
  import('../features/documents/document-page').then(m => ({ default: m.DocumentPage })),
);
const LazyMobileShareInbox = lazy(() =>
  import('../features/captures/composing/mobile-share-inbox').then(m => ({ default: m.MobileShareInbox })),
);
const LazyToolBridge = lazy(() => import('../features/tool-plugin/tool-bridge').then(m => ({ default: m.ToolBridge })));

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
  onDepartureGuardChange?: ((guard: DocumentDepartureGuard | undefined) => void) | undefined;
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
  onDepartureGuardChange,
  onTrashed,
}: DocumentWorkspaceProps) {
  return (
    <Suspense fallback={<DocumentRoutePending />}>
      <LazyDocumentPage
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
        onDepartureGuardChange={onDepartureGuardChange}
        onTrashed={onTrashed}
      />
    </Suspense>
  );
}

type SessionAuth = Pick<AuthSession, 'hasSession'> & Partial<Pick<AuthSession, 'logout' | 'subscribe'>>;

interface RouterContext {
  sessionAuth: SessionAuth;
  registerHistoryGuard: (guard: (event: PopStateEvent) => void) => () => void;
  assetApi?: AssetApi | undefined;
  documentApi?: DocumentApi | undefined;
  versionApi?: DocumentVersionApi | undefined;
  captureApi?: CaptureApi | undefined;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: SessionRoot,
  errorComponent: SessionError,
});

function SessionRoot() {
  const { sessionAuth } = rootRoute.useRouteContext();
  useEffect(
    () =>
      sessionAuth.subscribe?.(event => {
        if (event === 'signed-out') clearNotifications();
      }),
    [sessionAuth],
  );
  const location = useLocation();
  const isMobilePlatform = getPlatform().kind === 'mobile';
  const tool =
    location.pathname === '/tool' ||
    (location.pathname === '/login' &&
      new URLSearchParams(window.location.search).get('redirect')?.startsWith('/tool'));
  const publicRoute =
    location.pathname === '/login' || location.pathname === '/tool' || location.pathname === '/dev/design-system';
  const loginRedirect =
    location.pathname === '/login' && typeof (location.search as { redirect?: unknown }).redirect === 'string'
      ? (location.search as { redirect: string }).redirect
      : undefined;
  const content = (
    <SessionBoundary
      session={sessionAuth}
      enforceSession={!publicRoute}
      loginRedirectTo={tool ? '/tool' + (location.pathname === '/tool' ? window.location.search : '') : loginRedirect}
    >
      <PreferencesBoundary session={sessionAuth}>
        <Outlet />
        <NotificationViewport />
        {isMobilePlatform && (
          <Suspense fallback={null}>
            <LazyMobileShareInbox />
          </Suspense>
        )}
        <FavoriteUndoNotice />
      </PreferencesBoundary>
    </SessionBoundary>
  );
  return tool ? (
    <Suspense fallback={null}>
      <LazyToolBridge session={sessionAuth}>{content}</LazyToolBridge>
    </Suspense>
  ) : (
    content
  );
}

function SessionError({ error }: { error: Error }) {
  const appRouter = useRouter();
  return (
    <main className="login-page grid min-h-dvh place-items-center bg-surface px-5 py-12 text-foreground">
      <section className="login-panel w-full max-w-md">
        <p className="m-0 mb-8 text-sm font-semibold tracking-wide text-accent">DontsKb</p>
        <h1 className="m-0 text-[26px] font-semibold tracking-tight sm:text-[30px]">暂时无法打开工作区</h1>
        <p className="my-5 break-words text-sm leading-7 text-danger" role="alert">
          {error.message}
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Button variant="primary" type="button" onClick={() => void appRouter.invalidate()}>
            重试
          </Button>
          <a
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-muted no-underline hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus"
            href="/login"
          >
            返回登录
          </a>
        </div>
      </section>
    </main>
  );
}

function requireSession({ context, location }: { context: RouterContext; location: { href: string } }) {
  return context.sessionAuth.hasSession().then(hasSession => {
    if (!hasSession) {
      throw redirect({
        to: '/login',
        search: { redirect: location.href },
      });
    }
  });
}

const toolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tool',
  validateSearch: parseToolSearch,
  component: lazyRouteComponent(() => import('./routes/tool-route'), 'ToolRoute'),
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  beforeLoad: async args => {
    await requireSession(args);
    const url = new URL(args.location.href, window.location.origin);
    if (url.searchParams.get('section') === 'blog') {
      const tab = url.searchParams.get('tab');
      const search = tab === 'site' || tab === 'posts' || tab === 'tags' ? `?tab=${tab}` : '';
      throw redirect({ href: `/publishing${search}`, replace: true });
    }
  },
  validateSearch: parseSettingsSearch,
  pendingComponent: SettingsRoutePending,
  component: lazyRouteComponent(() => import('./routes/settings-route'), 'SettingsRoute'),
});

const publishingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/publishing',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(search.tab === 'site' || search.tab === 'posts' || search.tab === 'tags'
      ? { tab: search.tab as 'site' | 'posts' | 'tags' }
      : {}),
  }),
  pendingComponent: BlogRoutePending,
  component: lazyRouteComponent(() => import('./routes/publishing-route'), 'PublishingRoute'),
});

function DocumentInlinePending() {
  return (
    <div className="mx-auto w-full max-w-[680px] px-5 pt-9 md:px-10">
      <LoadingPlaceholder article label="正在加载文档…" />
    </div>
  );
}

const knowledgeLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_knowledge',
  pendingComponent: KnowledgeRoutePending,
  component: lazyRouteComponent(() => import('./routes/knowledge-layout-route'), 'KnowledgeLayoutRoute'),
});

const workspaceRoute = createRoute({
  getParentRoute: () => knowledgeLayoutRoute,
  path: '/',
  beforeLoad: async args => {
    await requireSession(args);
    if (getPlatform().kind === 'mobile' && args.search.home !== 'knowledge' && !args.search.q)
      throw redirect({ to: '/captures', replace: true });
  },
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
    ...(search.home === 'knowledge' ? { home: 'knowledge' as const } : {}),
  }),
  pendingComponent: HomeInlinePending,
  component: lazyRouteComponent(loadWorkspaceRoute, 'WorkspaceRoute'),
});

const allDocsRoute = createRoute({
  getParentRoute: () => knowledgeLayoutRoute,
  path: '/all-docs',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.tag === 'string' && search.tag.trim().length > 0 ? { tag: search.tag.trim() } : {}),
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
  }),
  pendingComponent: AllDocsInlinePending,
  component: lazyRouteComponent(loadAllDocsRoute, 'AllDocsRoute'),
});

function captureSearch(search: Record<string, unknown>): CaptureFilters {
  const normalized = filtersFromSearch(search);
  const filters = captureFiltersFromState(normalized);
  if (normalized.view === 'all') delete filters.view;
  return filters;
}

const capturesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/captures',
  beforeLoad: requireSession,
  validateSearch: captureSearch,
  pendingComponent: CapturesRoutePending,
  component: lazyRouteComponent(() => import('./routes/captures-route'), 'CapturesRoute'),
});

const captureDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/captures/$captureId',
  beforeLoad: requireSession,
  validateSearch: captureSearch,
  pendingComponent: CapturesRoutePending,
  component: lazyRouteComponent(() => import('./routes/captures-route'), 'CaptureDetailRoute'),
});

const documentRoute = createRoute({
  getParentRoute: () => knowledgeLayoutRoute,
  path: '/documents/$documentId',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.block === 'string' && search.block.length > 0 ? { block: search.block } : {}),
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
  }),
  pendingComponent: DocumentInlinePending,
  component: lazyRouteComponent(loadDocumentRoute, 'DocumentRoute'),
});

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

const devDesignSystemRoute = import.meta.env.DEV
  ? createRoute({
      getParentRoute: () => rootRoute,
      path: '/dev/design-system',
      component: lazyRouteComponent(() => import('../features/dev/design-system-page'), 'DesignSystemPage'),
    })
  : null;

function LoginRoute() {
  const { redirect: redirectTo } = loginRoute.useSearch();
  return <LoginPage {...(redirectTo === undefined ? {} : { redirectTo })} />;
}

interface AuthorizeDeviceSearch {
  user_code?: string;
}

const authorizeDeviceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/authorize-device',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>): AuthorizeDeviceSearch =>
    typeof search.user_code === 'string' && search.user_code.length > 0 ? { user_code: search.user_code } : {},
  component: AuthorizeDeviceRoute,
});

function AuthorizeDeviceRoute() {
  const { user_code: userCode } = authorizeDeviceRoute.useSearch();
  return <AuthorizeDevicePage {...(userCode === undefined ? {} : { userCode })} />;
}

const personalAgentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agent',
  validateSearch: agentSearch,
  beforeLoad: requireSession,
  pendingComponent: AgentRoutePending,
  component: lazyRouteComponent(() => import('./routes/agent-route'), 'AgentRoute'),
});

const routeTree = rootRoute.addChildren([
  personalAgentRoute,
  toolRoute,
  settingsRoute,
  publishingRoute,
  knowledgeLayoutRoute.addChildren([workspaceRoute, allDocsRoute, documentRoute]),
  capturesRoute,
  captureDetailRoute,
  authorizeDeviceRoute,
  loginRoute,
  ...(devDesignSystemRoute ? [devDesignSystemRoute] : []),
]);

export function createAppRouter({
  history,
  sessionAuth = authSession,
  assetApi,
  documentApi,
  versionApi,
  captureApi,
}: {
  // Browser history must be constructed after our traversal dispatcher.
  history?: RouterHistory | (() => RouterHistory);
  sessionAuth?: SessionAuth;
  assetApi?: AssetApi;
  documentApi?: DocumentApi;
  versionApi?: DocumentVersionApi;
  captureApi?: CaptureApi;
} = {}) {
  let historyGuard: ((event: PopStateEvent) => void) | undefined;
  const dispatchHistoryGuard = (event: PopStateEvent) => historyGuard?.(event);
  // Native Window popstate listeners run in registration order, with a
  // microtask checkpoint between callbacks. Register before TanStack can
  // start loading a route and unmount the departing document.
  window.addEventListener('popstate', dispatchHistoryGuard, { capture: true });
  const routerHistory = typeof history === 'function' ? history() : (history ?? createBrowserHistory());
  const destroyHistory = routerHistory.destroy;
  routerHistory.destroy = () => {
    historyGuard = undefined;
    window.removeEventListener('popstate', dispatchHistoryGuard, { capture: true });
    destroyHistory();
  };
  return createRouter({
    defaultPreload: 'intent',
    defaultPendingMs: 120,
    defaultPendingMinMs: 0,
    defaultPendingComponent: HomeRoutePending,
    routeTree,
    context: {
      sessionAuth,
      registerHistoryGuard: guard => {
        historyGuard = guard;
        return () => {
          if (historyGuard === guard) historyGuard = undefined;
        };
      },
      ...(assetApi === undefined ? {} : { assetApi }),
      ...(documentApi === undefined ? {} : { documentApi }),
      ...(versionApi === undefined ? {} : { versionApi }),
      ...(captureApi === undefined ? {} : { captureApi }),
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
