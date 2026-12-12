import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useCaptureApi } from '../../features/captures/capture-api';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import { useDocumentTree } from '../../features/documents/use-document-tree';
import { WorkspaceContent } from '../../features/workspace/workspace-content';
import { WorkspaceHome } from '../../features/workspace/workspace-home';
import { PendingDialog } from '../../ui/pending-dialog';
import { documentNavigationTarget } from '../document-navigation';
import { queryKeys } from '../query-keys';
import { prefetchDocument, preloadDocumentRoute } from '../route-preload';

const CaptureComposer = lazy(() =>
  import('../../features/captures/composing/capture-composer').then(m => ({ default: m.CaptureComposer })),
);

const ImportDialog = lazy(() =>
  import('../../features/imports/import-dialog').then(m => ({ default: m.ImportDialog })),
);

const workspaceRoute = getRouteApi('/_workspace/');

export function WorkspaceRoute() {
  const [captureOpen, setCaptureOpen] = useState(false);
  const captureTrigger = useRef<HTMLElement | null>(null);
  const openCapture = () => {
    captureTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCaptureOpen(true);
  };
  const closeCapture = () => {
    setCaptureOpen(false);
    requestAnimationFrame(() => captureTrigger.current?.focus({ preventScroll: true }));
  };
  const captureApi = useCaptureApi();
  const tags = useQuery({
    queryKey: queryKeys.captures.tags,
    queryFn: ({ signal }) => captureApi.listTags(signal),
    enabled: captureOpen,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const [importOpen, setImportOpen] = useState(false);
  const importTrigger = useRef<HTMLButtonElement>(null);
  const { documentApi } = workspaceRoute.useRouteContext();
  const queryClient = useQueryClient();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  const tree = useDocumentTree(api);
  const { q } = workspaceRoute.useSearch();
  const navigate = useNavigate();
  const closeImport = () => {
    setImportOpen(false);
    requestAnimationFrame(() => importTrigger.current?.focus());
  };

  // 在首页空闲时静默预热文档路由与编辑器 chunk，避免首次点击侧栏文章时触发整屏加载。
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => preloadDocumentRoute(), { timeout: 1200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => preloadDocumentRoute(), 250);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <WorkspaceContent
        documentTitle="工作区首页"
        contentLayout="home"
        onQuickCapture={openCapture}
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
            onPrefetchDocument={documentId => prefetchDocument(queryClient, api, documentId)}
            onOpenDocument={documentId => navigate(documentNavigationTarget(documentId))}
            onQuickCapture={openCapture}
            onOpenCaptures={() => void navigate({ to: '/captures' })}
          />
        }
      />
      {captureOpen && (
        <Suspense fallback={<PendingDialog title="正在打开随手记" onClose={closeCapture} />}>
          <CaptureComposer open onClose={closeCapture} existingTags={tags.data?.map(tag => tag.name)} />
        </Suspense>
      )}
      {importOpen && (
        <Suspense fallback={<PendingDialog title="正在打开导入窗口" onClose={closeImport} />}>
          <ImportDialog
            open
            onClose={closeImport}
            onImported={documents => {
              setImportOpen(false);
              const first = documents[0];
              if (first) void navigate(documentNavigationTarget(first.id));
            }}
          />
        </Suspense>
      )}
    </>
  );
}
