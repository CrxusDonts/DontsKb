import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useCreatePage } from '../../features/documents/creation/use-create-page';
import { useDocumentTree } from '../../features/documents/use-document-tree';
import { AllDocsView } from '../../features/workspace/all-docs-view';
import { WorkspaceContent } from '../../features/workspace/workspace-content';
import { documentNavigationTarget } from '../document-navigation';
import { prefetchDocument } from '../route-preload';

const allDocsRoute = getRouteApi('/_workspace/all-docs');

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
          onOpenDocument={documentId => navigate(documentNavigationTarget(documentId))}
        />
      }
    />
  );
}
