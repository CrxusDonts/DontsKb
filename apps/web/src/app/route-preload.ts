import type { QueryClient } from '@tanstack/react-query';
import { documentMutations } from '../features/documents/editing/document-mutations';
import type { DocumentApi } from '../features/documents/use-document';
import { queryKeys } from './query-keys';

let documentRoutePromise: Promise<typeof import('./routes/document-route')> | null = null;
let allDocsRoutePromise: Promise<typeof import('./routes/all-docs-route')> | null = null;
let workspaceRoutePromise: Promise<typeof import('./routes/workspace-route')> | null = null;

/** 复用同一个动态导入 Promise，既给 TanStack Router 用，也供空闲预热与悬停预加载调用。 */
export function loadDocumentRoute() {
  documentRoutePromise ??= import('./routes/document-route').catch(error => {
    documentRoutePromise = null;
    throw error;
  });
  return documentRoutePromise;
}

export function preloadDocumentRoute(): void {
  void loadDocumentRoute().catch(() => undefined);
}

/** 复用全部文档路由动态导入 Promise，展开标签或悬停入口时提前预热。 */
export function loadAllDocsRoute() {
  allDocsRoutePromise ??= import('./routes/all-docs-route').catch(error => {
    allDocsRoutePromise = null;
    throw error;
  });
  return allDocsRoutePromise;
}

export function preloadAllDocsRoute(): void {
  void loadAllDocsRoute().catch(() => undefined);
}

/** 复用工作区首页路由动态导入 Promise，悬停首页入口时提前预热。 */
export function loadWorkspaceRoute() {
  workspaceRoutePromise ??= import('./routes/workspace-route').catch(error => {
    workspaceRoutePromise = null;
    throw error;
  });
  return workspaceRoutePromise;
}

export function preloadWorkspaceRoute(): void {
  void loadWorkspaceRoute().catch(() => undefined);
}

/** 鼠标悬停/按下目录项或最近访问项时，提前预热文档路由代码与目标文章正文缓存。 */
export function prefetchDocument(
  queryClient: QueryClient | null | undefined,
  api: Pick<DocumentApi, 'getDocument'> | undefined,
  documentId: string,
): void {
  preloadDocumentRoute();
  if (!queryClient || !api || !documentId || documentMutations(queryClient).isPending(documentId)) return;
  void queryClient
    .prefetchQuery({
      queryKey: queryKeys.documents.detail(documentId),
      queryFn: ({ signal }) => api.getDocument(documentId, signal),
      staleTime: 30_000,
    })
    .catch(() => undefined);
}
