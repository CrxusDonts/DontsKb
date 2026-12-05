import { getRouteApi, Outlet, useMatch, useNavigate } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import type { CaptureApi, CaptureFilters } from '../../features/captures/capture-api';
import { CaptureWorkbench } from '../../features/captures/capture-workbench';
import {
  CaptureFilterNavigationContext,
  type CaptureFilterState,
  captureFiltersFromState,
  captureViewNames,
  filtersFromSearch,
  searchFromFilters,
  useCaptureFilterController,
} from '../../features/captures/listing/capture-filter-model';
import { CaptureSidebar } from '../../features/captures/listing/capture-sidebar';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import type { DocumentApi } from '../../features/documents/use-document';
import { WorkspaceContent } from '../../features/workspace/workspace-content';

const capturesRoute = getRouteApi('/_workspace/captures');

function CapturesShell({
  filterState,
  initialId,
  captureApi,
  documentApi,
}: {
  filterState: CaptureFilterState;
  initialId?: string | undefined;
  captureApi: CaptureApi | undefined;
  documentApi: DocumentApi | undefined;
}) {
  const filters = useMemo(() => captureFiltersFromState(filterState), [filterState]);
  const navigate = useNavigate();
  const filterController = useCaptureFilterController();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  const sidebarContext = useMemo(
    () => (
      <CaptureFilterNavigationContext.Provider value={filterController}>
        <CaptureSidebar api={captureApi} filters={filterState} onFiltersChange={filterController.changeFilters} />
      </CaptureFilterNavigationContext.Provider>
    ),
    [captureApi, filterController, filterState],
  );
  const handleFiltersChange = useCallback(
    (next: CaptureFilters) => {
      void navigate({
        to: '/captures',
        search: searchFromFilters(filtersFromSearch({ ...next })),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );
  return (
    <CaptureFilterNavigationContext.Provider value={filterController}>
      <WorkspaceContent
        contentLayout="collection"
        collectionTitle={captureViewNames[filterState.view]}
        documentTitle="收集箱"
        sidebarContext={sidebarContext}
        api={api}
        onCreatePage={parentId => void createPage(parentId)}
        createPageBusy={creating}
        createPageError={error}
        editor={
          <CaptureWorkbench
            api={captureApi}
            filters={filters}
            initialId={initialId}
            onFiltersChange={handleFiltersChange}
          />
        }
      />
      <Outlet />
    </CaptureFilterNavigationContext.Provider>
  );
}

export function CapturesRoute() {
  const { documentApi, captureApi } = capturesRoute.useRouteContext();
  const search = capturesRoute.useSearch();
  const detailMatch = useMatch({ from: '/_workspace/captures/$captureId', shouldThrow: false });
  const filterState = useMemo(
    () => filtersFromSearch({ view: search.view, kind: search.kind, tag: search.tag, q: search.q }),
    [search.view, search.kind, search.tag, search.q],
  );
  return (
    <CapturesShell
      filterState={filterState}
      initialId={detailMatch?.params.captureId}
      captureApi={captureApi}
      documentApi={documentApi}
    />
  );
}
