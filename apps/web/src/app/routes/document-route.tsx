import { getRouteApi, useLocation, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef } from 'react';
import { useLogoutDeparture } from '../../features/auth/session-boundary';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import { DocumentPage } from '../../features/documents/document-page';
import type { DocumentDepartureGuard } from '../../features/documents/editing/document-departure';
import { useDocumentHistoryDepartureGuard } from '../../features/documents/editing/use-document-history-departure';
import { registerDesktopNavigationGuard } from '../../platform/desktop-lifecycle';

const documentRoute = getRouteApi('/_knowledge/documents/$documentId');

export function DocumentRoute() {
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
    <DocumentPage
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
