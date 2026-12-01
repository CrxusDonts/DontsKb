import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import { useDocumentTree } from '../../features/workspace/tree/use-document-tree';
import { WorkspaceContent } from '../../features/workspace/workspace-content';
import { PendingDialog } from '../../ui/pending-dialog';
import { WorkspaceHome } from '../../features/workspace/workspace-home';
import { prefetchDocument, preloadDocumentRoute } from '../route-preload';

const ImportDialog = lazy(() =>
  import('../../features/imports/import-dialog').then(m => ({ default: m.ImportDialog })),
);

const workspaceRoute = getRouteApi('/_knowledge/');

export function WorkspaceRoute() {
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
            onPrefetchDocument={documentId => prefetchDocument(queryClient, api, documentId)}
            onOpenDocument={documentId =>
              navigate({ to: '/documents/$documentId', params: { documentId }, search: {} })
            }
            onOpenCaptures={() => void navigate({ to: '/captures' })}
          />
        }
      />
      {importOpen && (
        <Suspense fallback={<PendingDialog title="正在打开导入窗口" onClose={closeImport} />}>
          <ImportDialog
            open
            onClose={closeImport}
            onImported={documents => {
              setImportOpen(false);
              const first = documents[0];
              if (first) void navigate({ to: '/documents/$documentId', params: { documentId: first.id }, search: {} });
            }}
          />
        </Suspense>
      )}
    </>
  );
}
