import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { CaptureWorkbench } from '../../features/captures/capture-workbench';
import {
  CaptureFilterNavigationContext,
  captureFiltersFromState,
  captureStateNames,
  filtersFromSearch,
  searchFromFilters,
  useCaptureFilterController,
} from '../../features/captures/listing/capture-filter-model';
import { InboxSidebar } from '../../features/captures/listing/inbox-sidebar';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import { WorkspaceShell } from '../../features/workspace/workspace-shell';

const capturesRoute = getRouteApi('/captures');
const captureDetailRoute = getRouteApi('/captures/$captureId');

export function CapturesRoute() {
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

export function CaptureDetailRoute() {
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
