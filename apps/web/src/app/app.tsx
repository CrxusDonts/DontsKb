import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
  useNavigate,
} from '@tanstack/react-router';

import { hasAuthenticatedSession } from '../features/auth/auth-client';
import { LoginPage } from '../features/auth/login-page';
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

interface SessionAuth {
  hasSession(): Promise<boolean>;
}

interface RouterContext {
  sessionAuth: SessionAuth;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Outlet });
const documentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/documents/$documentId',
  beforeLoad: async ({ context, location }) => {
    if (!(await context.sessionAuth.hasSession())) {
      throw redirect({
        to: '/login',
        search: { redirect: location.href },
      });
    }
  },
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

const routeTree = rootRoute.addChildren([documentRoute, loginRoute]);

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
