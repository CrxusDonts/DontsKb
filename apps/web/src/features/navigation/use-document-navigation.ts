import type { createApiClient } from '@dontskb/api-client';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { changeFavorite } from './favorite-undo';

export interface NavigationDocument {
  documentId: string;
  title: string;
  previewText?: string;
  updatedAt: string;
}
export interface DocumentNavigation {
  favorites: readonly NavigationDocument[];
  recent: readonly NavigationDocument[];
}
export interface NavigationApi {
  list(signal: AbortSignal): Promise<DocumentNavigation>;
  favorite(documentId: string, favorite: boolean): Promise<void>;
  visit(documentId: string): Promise<void>;
}
export const documentNavigationKey = queryKeys.navigation.root;
export function createNavigationApi(client: ReturnType<typeof createApiClient>): NavigationApi {
  return {
    async list(signal) {
      const { data } = await client.GET('/api/v1/navigation', { signal });
      if (!data) throw new Error('导航暂时无法加载。');
      return data;
    },
    async favorite(id, favorite) {
      const { response } = await client.PUT('/api/v1/documents/{id}/favorite', {
        params: { path: { id } },
        body: { favorite },
      });
      if (!response.ok) throw new Error('收藏未能更新，请重试。');
    },
    async visit(id) {
      const { response } = await client.POST('/api/v1/documents/{id}/visit', { params: { path: { id } } });
      if (!response.ok) throw new Error('最近访问未能更新。');
    },
  };
}
export function useDocumentNavigation(workspaceId: string | undefined, enabled = true, providedApi?: NavigationApi) {
  const client = useApiClient();
  const api = useMemo(() => providedApi ?? createNavigationApi(client), [client, providedApi]);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.navigation.workspace(workspaceId),
    queryFn: ({ signal }) => api.list(signal),
    enabled: enabled && workspaceId !== undefined,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: ({
      documentId,
      favorite,
      workspaceId: targetWorkspace,
    }: {
      documentId: string;
      favorite: boolean;
      workspaceId: string | undefined;
    }) =>
      targetWorkspace === undefined
        ? Promise.reject(new Error('无法确定页面所属工作区，请重试。'))
        : changeFavorite(queryClient, api, targetWorkspace, documentId, favorite),
  });
  return {
    favorites: query.data?.favorites ?? [],
    recent: query.data?.recent ?? [],
    isLoading: query.isLoading,
    error: query.error,
    retry: () => void query.refetch(),
    favorite: (intent: { documentId: string; favorite: boolean }) => mutation.mutate({ ...intent, workspaceId }),
    favoritePending: mutation.isPending && mutation.variables?.workspaceId === workspaceId,
    favoriteError: mutation.variables?.workspaceId === workspaceId ? mutation.error : null,
    favoriteErrorDocumentId: mutation.variables?.documentId,
    retryFavorite: () => {
      if (mutation.variables && mutation.variables.workspaceId === workspaceId) mutation.mutate(mutation.variables);
    },
  };
}

/** Runs only after a document has loaded successfully, once per opened controller. */
export function useRecordDocumentVisit(documentId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  useEffect(() => {
    const controller = new AbortController();
    void client
      .POST('/api/v1/documents/{id}/visit', { params: { path: { id: documentId } }, signal: controller.signal })
      .then(({ response }) => {
        if (response.ok) return queryClient.invalidateQueries({ queryKey: documentNavigationKey });
        return undefined;
      })
      .catch(() => {
        /* Visit metadata must never block reading or saving. */
      });
    return () => controller.abort();
  }, [client, documentId, queryClient]);
}

export function updateNavigationTitle(client: QueryClient, documentId: string, title: string | undefined) {
  if (title === undefined) return;
  client.setQueriesData<DocumentNavigation>({ queryKey: documentNavigationKey }, current =>
    current === undefined
      ? undefined
      : {
          favorites: current.favorites.map(item => (item.documentId === documentId ? { ...item, title } : item)),
          recent: current.recent.map(item => (item.documentId === documentId ? { ...item, title } : item)),
        },
  );
}
