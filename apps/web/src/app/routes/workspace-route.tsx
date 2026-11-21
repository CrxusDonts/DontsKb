import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useRef, useState } from 'react';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import { useDocumentTree } from '../../features/workspace/tree/use-document-tree';
import { WorkspaceHome } from '../../features/workspace/workspace-home';
import { WorkspaceShell } from '../../features/workspace/workspace-shell';

const ImportDialog = lazy(() =>
  import('../../features/imports/import-dialog').then(m => ({ default: m.ImportDialog })),
);

const workspaceRoute = getRouteApi('/');

export function WorkspaceRoute() {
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
      {importOpen && (
        <Suspense fallback={null}>
          <ImportDialog
            open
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
        </Suspense>
      )}
    </>
  );
}
