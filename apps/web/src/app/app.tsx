import { AtmosphereBackdrop } from '@dontskb/ui/kit/atmosphere';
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
import { SessionBoundary } from '../features/auth/session-boundary';
import type { CaptureApi, CaptureFilters } from '../features/captures/capture-api';
import { captureFiltersFromState, filtersFromSearch } from '../features/captures/listing/capture-filter-model';
import type { DocumentVersionApi } from '../features/documents/history/use-document-versions';
import type { DocumentApi } from '../features/documents/use-document';
import { FavoriteUndoNotice } from '../features/navigation/favorite-undo-notice';
import { agentSearch } from '../features/personal-agent/conversation/conversation-location';
import { parseSettingsSearch } from '../features/settings/settings-search';
import { parseToolSearch } from '../features/tool-plugin/protocol';
import { getPlatform } from '../platform/runtime';
import { clearNotifications, NotificationViewport } from '../ui/notifications';
import { PreferencesBoundary } from './preferences-boundary';
import { loadAllDocsRoute, loadDocumentRoute, loadWorkspaceRoute } from './route-preload';
import {
  AgentInlinePending,
  AllDocsInlinePending,
  BlogInlinePending,
  CapturesInlinePending,
  DocumentInlinePending,
  HomeInlinePending,
  SettingsInlinePending,
  ToolRoutePending,
  WorkspaceRoutePending,
} from './route-shell-skeleton';

const LazyMobileShareInbox = lazy(() =>
  import('../features/captures/composing/mobile-share-inbox').then(m => ({ default: m.MobileShareInbox })),
);
const LazyToolBridge = lazy(() => import('../features/tool-plugin/tool-bridge').then(m => ({ default: m.ToolBridge })));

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
    (location.pathname === '/login' && new URLSearchParams(location.searchStr).get('redirect')?.startsWith('/tool'));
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
      loginRedirectTo={tool ? '/tool' + (location.pathname === '/tool' ? location.searchStr : '') : loginRedirect}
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
    <Suspense fallback={<ToolRoutePending />}>
      <LazyToolBridge session={sessionAuth}>{content}</LazyToolBridge>
    </Suspense>
  ) : (
    content
  );
}

function SessionError({ error }: { error: Error }) {
  const appRouter = useRouter();
  return (
    <main className="login-page relative isolate grid min-h-dvh place-items-center bg-transparent px-5 py-12 font-kb-ui text-kb-ink">
      <AtmosphereBackdrop variant="quiet" fixed={false} />
      <section className="login-panel kb-glass-panel w-full max-w-md rounded-kb-hero-panel p-8 max-sm:p-6">
        <p className="m-0 mb-6 text-sm font-semibold text-kb-amber">DontsKb</p>
        <h1 className="m-0 text-[26px] font-bold tracking-tight text-kb-ink sm:text-[30px]">暂时无法打开工作区</h1>
        <p className="my-5 break-words text-sm leading-7 text-kb-danger" role="alert">
          {error.message}
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" type="button" onClick={() => void appRouter.invalidate()}>
            重试
          </Button>
          <a
            className="inline-flex min-h-10 items-center rounded-full px-4 text-sm text-kb-ink-2 no-underline hover:bg-kb-hover hover:text-kb-ink focus-visible:outline-2 focus-visible:outline-kb-amber"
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
  pendingComponent: ToolRoutePending,
  component: lazyRouteComponent(() => import('./routes/tool-route'), 'ToolRoute'),
});

const workspaceLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_workspace',
  pendingComponent: WorkspaceRoutePending,
  component: lazyRouteComponent(() => import('./routes/workspace-layout-route'), 'WorkspaceLayoutRoute'),
});

const settingsRoute = createRoute({
  getParentRoute: () => workspaceLayoutRoute,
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
  pendingComponent: SettingsInlinePending,
  component: lazyRouteComponent(() => import('./routes/settings-route'), 'SettingsRoute'),
});

const publishingRoute = createRoute({
  getParentRoute: () => workspaceLayoutRoute,
  path: '/publishing',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(search.tab === 'site' || search.tab === 'posts' || search.tab === 'tags' || search.tab === 'shares'
      ? { tab: search.tab as 'site' | 'posts' | 'tags' | 'shares' }
      : {}),
  }),
  pendingComponent: BlogInlinePending,
  component: lazyRouteComponent(() => import('./routes/publishing-route'), 'PublishingRoute'),
});

const workspaceRoute = createRoute({
  getParentRoute: () => workspaceLayoutRoute,
  path: '/',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
    ...(search.home === 'knowledge' ? { home: 'knowledge' as const } : {}),
  }),
  pendingComponent: HomeInlinePending,
  component: lazyRouteComponent(loadWorkspaceRoute, 'WorkspaceRoute'),
});

const allDocsRoute = createRoute({
  getParentRoute: () => workspaceLayoutRoute,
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

function CapturesOutletLeaf() {
  return null;
}

const capturesRoute = createRoute({
  getParentRoute: () => workspaceLayoutRoute,
  path: '/captures',
  beforeLoad: requireSession,
  validateSearch: captureSearch,
  pendingComponent: CapturesInlinePending,
  component: lazyRouteComponent(() => import('./routes/captures-route'), 'CapturesRoute'),
});

const capturesIndexRoute = createRoute({
  getParentRoute: () => capturesRoute,
  path: '/',
  component: CapturesOutletLeaf,
});

const captureDetailRoute = createRoute({
  getParentRoute: () => capturesRoute,
  path: '/$captureId',
  pendingComponent: CapturesInlinePending,
  component: CapturesOutletLeaf,
});

const documentRoute = createRoute({
  getParentRoute: () => workspaceLayoutRoute,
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
  getParentRoute: () => workspaceLayoutRoute,
  path: '/agent',
  validateSearch: agentSearch,
  beforeLoad: requireSession,
  pendingComponent: AgentInlinePending,
  component: lazyRouteComponent(() => import('./routes/agent-route'), 'AgentRoute'),
});

const routeTree = rootRoute.addChildren([
  workspaceLayoutRoute.addChildren([
    workspaceRoute,
    allDocsRoute,
    documentRoute,
    capturesRoute.addChildren([capturesIndexRoute, captureDetailRoute]),
    personalAgentRoute,
    publishingRoute,
    settingsRoute,
  ]),
  toolRoute,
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
    defaultPendingComponent: WorkspaceRoutePending,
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
