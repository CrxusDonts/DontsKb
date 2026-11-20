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
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BlogPage } from '../features/blog/blog-page';
import type { CaptureApi, CaptureFilters } from '../features/captures/capture-api';
import { CaptureWorkbench } from '../features/captures/capture-workbench';
import { MobileShareInbox } from '../features/captures/composing/mobile-share-inbox';
import {
  CaptureFilterNavigationContext,
  captureFiltersFromState,
  captureStateNames,
  filtersFromSearch,
  searchFromFilters,
  useCaptureFilterController,
} from '../features/captures/listing/capture-filter-model';
import { InboxSidebar } from '../features/captures/listing/inbox-sidebar';
import { useCreatePage } from '../features/documents/creation/use-create-page';
import { useDocumentHistoryDepartureGuard } from '../features/documents/editing/use-document-history-departure';
import { ImportDialog } from '../features/imports/import-dialog';
import { FavoriteUndoNotice } from '../features/navigation/favorite-undo-notice';
import PersonalAgentPage from '../features/personal-agent/agent-page';
import { agentSearch } from '../features/personal-agent/conversation/conversation-location';
import { SettingsPage } from '../features/settings/settings-page';
import {
  initialSettingsSection,
  parseSettingsSearch,
  settingsSectionSearch,
} from '../features/settings/settings-search';
import { parseToolSearch } from '../features/tool-plugin/protocol';
import { ToolBridge } from '../features/tool-plugin/tool-bridge';
import { ToolPage } from '../features/tool-plugin/tool-page';
import { clearNotifications, NotificationViewport } from '../ui/notifications';
import { workspaceViewTransitions } from './workspace-view-transitions';

export { createPage } from '../features/documents/creation/use-create-page';

import { Button } from '@dontskb/ui/kit/button';
import type { AssetApi } from '../features/assets/asset-api';
import { authSession } from '../features/auth/auth-client';
import type { AuthSession } from '../features/auth/auth-session';
import { AuthorizeDevicePage } from '../features/auth/authorize-device-page';
import { LoginPage } from '../features/auth/login-page';
import { SessionBoundary, useLogoutDeparture } from '../features/auth/logout-button';
import { DocumentPage } from '../features/documents/document-page';
import type { DocumentDepartureGuard } from '../features/documents/editing/document-departure';
import type { DraftStore } from '../features/documents/editing/draft-store';
import type { DocumentVersionApi } from '../features/documents/history/use-document-versions';
import { type DocumentApi } from '../features/documents/use-document';
import type { DocumentSearchApi } from '../features/search/use-document-search';
import { useDocumentTree } from '../features/workspace/tree/use-document-tree';
import { WorkspaceHome } from '../features/workspace/workspace-home';
import { WorkspaceShell } from '../features/workspace/workspace-shell';
import { registerDesktopNavigationGuard } from '../platform/desktop-lifecycle';
import { getPlatform } from '../platform/runtime';
import { PreferencesBoundary } from './preferences-boundary';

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
      onDepartureGuardChange={onDepartureGuardChange}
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
  const tool =
    location.pathname === '/tool' ||
    (location.pathname === '/login' &&
      new URLSearchParams(window.location.search).get('redirect')?.startsWith('/tool'));
  const publicRoute =
    location.pathname === '/login' ||
    location.pathname === '/tool' ||
    location.pathname === '/dev/design-system';
  const loginRedirect =
    location.pathname === '/login' && typeof (location.search as { redirect?: unknown }).redirect === 'string'
      ? (location.search as { redirect: string }).redirect
      : undefined;
  const content = (
    <SessionBoundary
      session={sessionAuth}
      enforceSession={!publicRoute}
      loginRedirectTo={
        tool ? '/tool' + (location.pathname === '/tool' ? window.location.search : '') : loginRedirect
      }
    >
      <PreferencesBoundary session={sessionAuth}>
        <Outlet />
        <NotificationViewport />
        <MobileShareInbox />
        <FavoriteUndoNotice />
      </PreferencesBoundary>
    </SessionBoundary>
  );
  return tool ? <ToolBridge session={sessionAuth}>{content}</ToolBridge> : content;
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
  component: ToolRoute,
});
function ToolRoute() {
  const { sessionAuth, documentApi, captureApi, assetApi, versionApi } = toolRoute.useRouteContext();
  const search = toolRoute.useSearch();
  const navigate = useNavigate();
  return (
    <ToolPage
      search={search}
      session={sessionAuth}
      documentApi={documentApi}
      captureApi={captureApi}
      assetApi={assetApi}
      versionApi={versionApi}
      onNavigate={search => navigate({ to: '/tool', search, replace: true })}
    />
  );
}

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
  component: SettingsRoute,
});

function SettingsRoute() {
  const search = settingsRoute.useSearch();
  const navigate = useNavigate({ from: '/settings' });
  return (
    <SettingsPage
      initialSection={initialSettingsSection(search.section)}
      agentTab={search.tab}
      conversation={search.conversation}
      returnTo={search.returnTo}
      onSectionChange={section =>
        void navigate({
          search: parseSettingsSearch({ ...search, section: settingsSectionSearch(section), tab: undefined }),
        })
      }
      onAgentTabChange={tab =>
        void navigate({ search: { ...search, section: tab === 'memory' ? 'agent' : 'connections', tab } })
      }
    />
  );
}

const publishingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/publishing',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(search.tab === 'site' || search.tab === 'posts' || search.tab === 'tags'
      ? { tab: search.tab as 'site' | 'posts' | 'tags' }
      : {}),
  }),
  component: () => <BlogPage initialTab={publishingRoute.useSearch().tab} />,
});

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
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
  component: WorkspaceRoute,
});

function WorkspaceRoute() {
  const [importOpen, setImportOpen] = useState(false);
  const importTrigger = useRef<HTMLButtonElement>(null);
  const { documentApi } = workspaceRoute.useRouteContext();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  const tree = useDocumentTree(api);
  const { q } = workspaceRoute.useSearch();
  const navigate = useNavigate();
  return (
    <>
      <WorkspaceShell
        documentTitle="工作区首页"
        contentLayout="home"
        workspaceId={tree.items[0]?.workspaceId}
        api={api}
        searchQuery={q}
        onSearchQueryChange={query => {
          void navigate({
            to: '/',
            search: query === undefined ? {} : { q: query },
            replace: true,
            resetScroll: false,
          });
        }}
        onOpenDocument={(documentId, blockId) =>
          navigate({
            to: '/documents/$documentId',
            params: { documentId },
            search: blockId === undefined ? {} : { block: blockId },
            state: blockId === undefined ? {} : { blockNavigationToken: crypto.randomUUID() },
            resetScroll: blockId === undefined,
          })
        }
        onCreatePage={parentId => void createPage(parentId)}
        createPageBusy={creating}
        createPageError={error}
        editor={
          <WorkspaceHome
            items={tree.items}
            pending={tree.isPending}
            error={tree.error}
            retry={tree.retry}
            creating={creating}
            createError={error}
            onCreate={() => void createPage(null)}
            onImport={() => setImportOpen(true)}
            importTrigger={importTrigger}
            onOpenDocument={documentId =>
              navigate({ to: '/documents/$documentId', params: { documentId }, search: {} })
            }
            onOpenCaptures={() => void navigate({ to: '/captures' })}
          />
        }
      />
      <ImportDialog
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          requestAnimationFrame(() => importTrigger.current?.focus());
        }}
        onImported={documents => {
          setImportOpen(false);
          const first = documents[0];
          if (first) void navigate({ to: '/documents/$documentId', params: { documentId: first.id }, search: {} });
        }}
      />
    </>
  );
}

function captureSearch(search: Record<string, unknown>): CaptureFilters {
  const normalized = filtersFromSearch(search);
  const filters = captureFiltersFromState(normalized);
  if (normalized.state === 'pending') delete filters.organizationState;
  else filters.organizationState = normalized.state;
  return filters;
}
const capturesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/captures',
  beforeLoad: requireSession,
  validateSearch: captureSearch,
  component: CapturesRoute,
});
const captureDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/captures/$captureId',
  beforeLoad: requireSession,
  validateSearch: captureSearch,
  component: CaptureDetailRoute,
});
function CapturesRoute() {
  const { documentApi, captureApi } = capturesRoute.useRouteContext();
  const filters = captureFiltersFromState(filtersFromSearch(capturesRoute.useSearch()));
  const navigate = useNavigate();
  const filterController = useCaptureFilterController();
  const filterState = filtersFromSearch({ ...filters });
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  return (
    <CaptureFilterNavigationContext.Provider value={filterController}>
      <WorkspaceShell
        contentLayout="collection"
        collectionTitle={filterState.trashed ? '收集回收站' : captureStateNames[filterState.state]}
        documentTitle="收集箱"
        sidebarContext={
          <InboxSidebar api={captureApi} filters={filterState} onFiltersChange={filterController.changeFilters} />
        }
        api={api}
        onCreatePage={parentId => void createPage(parentId)}
        createPageBusy={creating}
        createPageError={error}
        onOpenDocument={documentId => navigate({ to: '/documents/$documentId', params: { documentId } })}
        editor={
          <CaptureWorkbench
            api={captureApi}
            filters={filters}
            onFiltersChange={next =>
              void navigate({
                to: '/captures',
                search: searchFromFilters(filtersFromSearch({ ...next })),
                replace: true,
                resetScroll: false,
              })
            }
          />
        }
      />
    </CaptureFilterNavigationContext.Provider>
  );
}
function CaptureDetailRoute() {
  const { documentApi, captureApi } = captureDetailRoute.useRouteContext();
  const { captureId } = captureDetailRoute.useParams();
  const filters = captureFiltersFromState(filtersFromSearch(captureDetailRoute.useSearch()));
  const navigate = useNavigate();
  const filterController = useCaptureFilterController();
  const filterState = filtersFromSearch({ ...filters });
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  return (
    <CaptureFilterNavigationContext.Provider value={filterController}>
      <WorkspaceShell
        contentLayout="collection"
        collectionTitle={filterState.trashed ? '收集回收站' : captureStateNames[filterState.state]}
        documentTitle="收集箱"
        sidebarContext={
          <InboxSidebar api={captureApi} filters={filterState} onFiltersChange={filterController.changeFilters} />
        }
        api={api}
        onCreatePage={parentId => void createPage(parentId)}
        createPageBusy={creating}
        createPageError={error}
        onOpenDocument={documentId => navigate({ to: '/documents/$documentId', params: { documentId } })}
        editor={
          <CaptureWorkbench
            api={captureApi}
            filters={filters}
            initialId={captureId}
            onFiltersChange={next =>
              void navigate({
                to: '/captures',
                search: searchFromFilters(filtersFromSearch({ ...next })),
                replace: true,
                resetScroll: false,
              })
            }
          />
        }
      />
    </CaptureFilterNavigationContext.Provider>
  );
}

const documentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/documents/$documentId',
  beforeLoad: requireSession,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.block === 'string' && search.block.length > 0 ? { block: search.block } : {}),
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
  }),
  component: DocumentRoute,
});

function DocumentRoute() {
  const { documentId } = documentRoute.useParams();
  const { block, q } = documentRoute.useSearch();
  const blockNavigationToken = useLocation({ select: location => location.state.blockNavigationToken });
  const { assetApi, documentApi, versionApi, registerHistoryGuard } = documentRoute.useRouteContext();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  const navigate = useNavigate();
  const departureGuardRef = useRef<DocumentDepartureGuard | undefined>(undefined);
  const getDepartureGuard = useCallback(() => departureGuardRef.current, []);
  useEffect(() => registerDesktopNavigationGuard(() => departureGuardRef.current?.() ?? Promise.resolve(true)), []);
  const registerLogoutDeparture = useLogoutDeparture();
  useEffect(
    () =>
      registerLogoutDeparture(() => departureGuardRef.current?.({ waitForCheckpoint: true }) ?? Promise.resolve(true)),
    [registerLogoutDeparture],
  );
  const registerDepartureGuard = useCallback((guard: DocumentDepartureGuard | undefined) => {
    departureGuardRef.current = guard;
  }, []);
  useDocumentHistoryDepartureGuard({
    currentPathname: `/documents/${documentId}`,
    getGuard: getDepartureGuard,
    registerHistoryGuard,
  });

  return (
    <DocumentWorkspace
      documentId={documentId}
      api={api}
      targetBlockId={block}
      blockNavigationToken={blockNavigationToken}
      searchQuery={q}
      onSearchQueryChange={query => {
        void navigate({
          to: '/documents/$documentId',
          params: { documentId },
          search: {
            ...(block === undefined ? {} : { block }),
            ...(query === undefined ? {} : { q: query }),
          },
          replace: true,
          state: state => state,
          resetScroll: false,
        });
      }}
      onOpenDocument={(nextDocumentId, blockId) => {
        return navigate({
          to: '/documents/$documentId',
          params: { documentId: nextDocumentId },
          search: blockId === undefined ? {} : { block: blockId },
          state: blockId === undefined ? {} : { blockNavigationToken: crypto.randomUUID() },
          resetScroll: blockId === undefined,
        });
      }}
      onCreatePage={parentId => void createPage(parentId)}
      createPageBusy={creating}
      createPageError={error}
      assetApi={assetApi}
      versionApi={versionApi}
      onDepartureGuardChange={registerDepartureGuard}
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
  component: () => <PersonalAgentPage {...personalAgentRoute.useSearch()} />,
});

const routeTree = rootRoute.addChildren([
  personalAgentRoute,
  toolRoute,
  settingsRoute,
  publishingRoute,
  workspaceRoute,
  capturesRoute,
  captureDetailRoute,
  documentRoute,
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
    defaultViewTransition: workspaceViewTransitions(),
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
