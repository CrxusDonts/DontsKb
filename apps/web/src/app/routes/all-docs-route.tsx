import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import { AllDocsView } from '../../features/workspace/all-docs-view';
import { useDocumentTree } from '../../features/workspace/tree/use-document-tree';
import { WorkspaceContent } from '../../features/workspace/workspace-content';
import { prefetchDocument } from '../route-preload';

const allDocsRoute = getRouteApi('/_knowledge/all-docs');

export function AllDocsRoute() {
  const { documentApi } = allDocsRoute.useRouteContext();
  const queryClient = useQueryClient();
  const { api, creating, createPage, error } = useCreatePage(documentApi);
  const tree = useDocumentTree(api);
  const { tag, q } = allDocsRoute.useSearch();
  const navigate = useNavigate();

  return (
    <WorkspaceContent
      documentTitle="全部文档"
      contentLayout="all-docs"
      activeTag={tag}
      workspaceId={tree.items[0]?.workspaceId}
      api={api}
      searchQuery={q}
      onSearchQueryChange={query => {
        void navigate({
          to: '/all-docs',
          search: {
            ...(tag === undefined ? {} : { tag }),
            ...(query === undefined ? {} : { q: query }),
          },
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
        <AllDocsView
          items={tree.items}
          treePending={tree.isPending}
          treeError={tree.error}
          retryTree={tree.retry}
          activeTag={tag}
          onTagChange={nextTag => {
            void navigate({
              to: '/all-docs',
              search: {
                ...(nextTag === undefined ? {} : { tag: nextTag }),
                ...(q === undefined ? {} : { q }),
              },
              replace: true,
              resetScroll: false,
            });
          }}
          creating={creating}
          onCreate={() => void createPage(null)}
          onPrefetchDocument={documentId => prefetchDocument(queryClient, api, documentId)}
          onOpenDocument={documentId => navigate({ to: '/documents/$documentId', params: { documentId }, search: {} })}
        />
      }
    />
  );
}
