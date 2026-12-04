import { getRouteApi, useNavigate } from '@tanstack/react-router';
import type { CaptureApi } from '../../features/captures/capture-api';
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
const captureDetailRoute = getRouteApi('/_workspace/captures/$captureId');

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
  const filters = captureFiltersFromState(filterState);
  const navigate = useNavigate();
  const filterController = useCaptureFilterController();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  return (
    <CaptureFilterNavigationContext.Provider value={filterController}>
      <WorkspaceContent
        contentLayout="collection"
        collectionTitle={captureViewNames[filterState.view]}
        documentTitle="收集箱"
        sidebarContext={
          <CaptureFilterNavigationContext.Provider value={filterController}>
            <CaptureSidebar api={captureApi} filters={filterState} onFiltersChange={filterController.changeFilters} />
          </CaptureFilterNavigationContext.Provider>
        }
        api={api}
        onCreatePage={parentId => void createPage(parentId)}
        createPageBusy={creating}
        createPageError={error}
        editor={
          <CaptureWorkbench
            api={captureApi}
            filters={filters}
            initialId={initialId}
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

export function CapturesRoute() {
  const { documentApi, captureApi } = capturesRoute.useRouteContext();
  const filterState = filtersFromSearch(capturesRoute.useSearch());
  return <CapturesShell filterState={filterState} captureApi={captureApi} documentApi={documentApi} />;
}

export function CaptureDetailRoute() {
  const { documentApi, captureApi } = captureDetailRoute.useRouteContext();
  const { captureId } = captureDetailRoute.useParams();
  const filterState = filtersFromSearch(captureDetailRoute.useSearch());
  return (
    <CapturesShell filterState={filterState} initialId={captureId} captureApi={captureApi} documentApi={documentApi} />
  );
}
