import { BackendApiError, backendData, createBackendClient } from '@dontskb/api-client';
import { useIsMutating, useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useBackendClient } from '../../../app/providers';
import { queryKeys } from '../../../app/query-keys';

export const maxTagNameCodePoints = 50;
const tagPageSize = 100;

export interface DocumentTag {
  id?: string;
  name: string;
  normalizedName: string;
}

export interface DocumentTagsApi {
  listWorkspaceTags(query?: string, firstPage?: readonly DocumentTag[]): Promise<readonly DocumentTag[]>;
  listDocumentTags(documentId: string): Promise<readonly DocumentTag[]>;
  replaceDocumentTags(
    documentId: string,
    names: readonly string[],
    assigned?: readonly DocumentTag[],
  ): Promise<readonly DocumentTag[]>;
}

type ApiClient = ReturnType<typeof createBackendClient>;

function toDocumentTag(tag: { id: string; name: string }): DocumentTag {
  return { id: tag.id, name: tag.name, normalizedName: tag.name.toLowerCase() };
}
export function createDocumentTagsApi(apiClient: ApiClient): DocumentTagsApi {
  return {
    async listWorkspaceTags(query, firstPage) {
      const prefix = query?.trim() ?? '';
      if ([...prefix].length > maxTagNameCodePoints) return [];
      const items =
        firstPage ??
        backendData(await apiClient.GET('/api/v1/tags', { params: { query: { limit: tagPageSize } } })).map(
          toDocumentTag,
        );
      const key = normalizePrefix(prefix);
      const matches = items.filter(tag => tag.normalizedName.startsWith(key));
      if (prefix && items.length >= tagPageSize && !matches.some(tag => tag.normalizedName === key)) {
        const exact = await apiClient.GET('/api/v1/tags/by-name', { params: { query: { name: prefix } } });
        if (exact.response.status !== 404) matches.push(toDocumentTag(backendData(exact)));
      }
      return matches;
    },
    async listDocumentTags(documentId) {
      return backendData(
        await apiClient.GET('/api/v1/documents/{id}/tags', { params: { path: { id: documentId } } }),
      ).map(toDocumentTag);
    },
    async replaceDocumentTags(documentId, names, assigned = []) {
      // 保留原有关联的身份。改名后的旧名称不能在移除其他标签时被重新创建。
      const retained = new Map(assigned.map(tag => [tag.normalizedName, tag.id]));
      const ids: string[] = [];
      for (const rawName of names) {
        const name = rawName.trim();
        const id = retained.get(normalizePrefix(name));
        if (id) {
          ids.push(id);
          continue;
        }
        const existing = await apiClient.GET('/api/v1/tags/by-name', { params: { query: { name } } });
        if (existing.response.status !== 404) {
          ids.push(backendData(existing).id);
          continue;
        }
        const created = await apiClient.POST('/api/v1/tags', { body: { name } });
        try {
          ids.push(backendData(created).id);
        } catch (error) {
          if (!(error instanceof BackendApiError) || error.code !== 'tag_exists') throw error;
          ids.push(backendData(await apiClient.GET('/api/v1/tags/by-name', { params: { query: { name } } })).id);
        }
      }
      return backendData(
        await apiClient.PUT('/api/v1/documents/{id}/tags', {
          params: { path: { id: documentId } },
          body: { tagIds: ids },
        }),
      ).map(toDocumentTag);
    },
  };
}

function useDocumentTagsApi(providedApi?: DocumentTagsApi): DocumentTagsApi {
  const apiClient = useBackendClient();
  const defaultApi = useMemo(() => createDocumentTagsApi(apiClient), [apiClient]);
  return providedApi ?? defaultApi;
}

function normalizePrefix(prefix: string): string {
  return prefix.trim().toLowerCase();
}

function optimisticTags(names: readonly string[]): readonly DocumentTag[] {
  const byNormalizedName = new Map<string, DocumentTag>();
  for (const rawName of names) {
    const name = rawName.trim();
    const normalizedName = normalizePrefix(name);
    if (name.length > 0 && !byNormalizedName.has(normalizedName)) {
      byNormalizedName.set(normalizedName, { name, normalizedName });
    }
  }
  return [...byNormalizedName.values()];
}

export const workspaceTagsQueryRoot = queryKeys.workspaceTags.root;

export function workspaceTagsQueryKey(prefix: string) {
  return queryKeys.workspaceTags.matching(normalizePrefix(prefix));
}

export function documentTagsQueryKey(documentId: string) {
  return queryKeys.documents.tags(documentId);
}

export function documentTagsMutationKey(documentId: string) {
  return queryKeys.documents.tagMutation(documentId);
}

function workspaceTagPage(api: DocumentTagsApi) {
  return {
    queryKey: workspaceTagsQueryKey(''),
    queryFn: () => api.listWorkspaceTags(),
    staleTime: 30_000,
  };
}

/** 全部文档只加载首屏标签。直接打开后续标签的链接时，再按名称精确查找。 */
export function useWorkspaceTagFilter(api: DocumentTagsApi, activeTag?: string) {
  const page = useQuery(workspaceTagPage(api));
  const workspaceTags = page.data ?? [];
  const normalizedActiveTag = normalizePrefix(activeTag ?? '') || undefined;
  const listed = normalizedActiveTag
    ? workspaceTags.find(tag => tag.normalizedName === normalizedActiveTag || tag.id === activeTag)
    : undefined;
  const needsLookup = !!normalizedActiveTag && !listed && workspaceTags.length >= tagPageSize;
  const exact = useQuery({
    queryKey: queryKeys.workspaceTags.exact(normalizedActiveTag ?? ''),
    queryFn: async () => {
      const matches = await api.listWorkspaceTags(normalizedActiveTag, workspaceTags);
      return matches.find(tag => tag.normalizedName === normalizedActiveTag) ?? null;
    },
    enabled: needsLookup,
    staleTime: 30_000,
    retry: false,
  });
  return {
    workspaceTags,
    normalizedActiveTag,
    matchedTag: listed ?? (needsLookup ? exact.data : undefined),
    isPending: page.isPending || (needsLookup && exact.isPending),
    error: page.error ?? (needsLookup ? exact.error : null),
    retry: () => (page.error ? page.refetch() : exact.refetch()),
  };
}

export function useDocumentTagAssignments(documentId: string, providedApi?: DocumentTagsApi) {
  const api = useDocumentTagsApi(providedApi);
  const queryClient = useQueryClient();
  const documentQueryKey = documentTagsQueryKey(documentId);
  const documentMutationKey = documentTagsMutationKey(documentId);
  const activeDocumentMutations = useIsMutating({ mutationKey: documentMutationKey });
  const documentMutationStates = useMutationState({
    filters: { mutationKey: documentMutationKey },
    select: mutation => ({
      status: mutation.state.status,
      error: mutation.state.error,
    }),
  });
  const latestDocumentMutation = documentMutationStates.at(-1);
  const documentQuery = useQuery({
    queryKey: documentQueryKey,
    queryFn: () => api.listDocumentTags(documentId),
    enabled: activeDocumentMutations === 0,
    retry: false,
  });
  const replaceMutation = useMutation({
    mutationKey: documentMutationKey,
    mutationFn: ({ names, assigned }: { names: readonly string[]; assigned: readonly DocumentTag[] }) =>
      api.replaceDocumentTags(documentId, names, assigned),
    onMutate: async ({ names }) => {
      await queryClient.cancelQueries({ queryKey: documentQueryKey });
      const snapshot = queryClient.getQueryData<readonly DocumentTag[]>(documentQueryKey);
      queryClient.setQueryData<readonly DocumentTag[]>(documentQueryKey, optimisticTags(names));
      return { snapshot };
    },
    onError: (_error, _names, context) => {
      queryClient.setQueryData(documentQueryKey, context?.snapshot);
    },
    onSuccess: savedTags => {
      queryClient.setQueryData(documentQueryKey, savedTags);
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspaceTagsQueryRoot }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.allDocsTagsRoot }),
        queryClient.invalidateQueries({ queryKey: queryKeys.search.root }),
      ]);
    },
  });

  return {
    api,
    items: documentQuery.data ?? [],
    isPending: documentQuery.isPending,
    error: documentQuery.error,
    saveError: latestDocumentMutation?.status === 'error' ? latestDocumentMutation.error : null,
    isSaving: activeDocumentMutations > 0 || replaceMutation.isPending,
    replaceTags: (names: readonly string[]) =>
      replaceMutation.mutateAsync({ names, assigned: documentQuery.data ?? [] }),
    retry: () => void documentQuery.refetch(),
  };
}

export function useDocumentTags(documentId: string, prefix: string, providedApi?: DocumentTagsApi) {
  const { api, ...assignments } = useDocumentTagAssignments(documentId, providedApi);
  const queryClient = useQueryClient();
  const normalizedPrefix = normalizePrefix(prefix);
  const page = workspaceTagPage(api);
  const workspaceQuery = useQuery(
    normalizedPrefix
      ? {
          queryKey: workspaceTagsQueryKey(normalizedPrefix),
          queryFn: async () => api.listWorkspaceTags(normalizedPrefix, await queryClient.fetchQuery(page)),
        }
      : page,
  );
  return {
    ...assignments,
    suggestions: workspaceQuery.data ?? [],
    suggestionsPending: workspaceQuery.isPending,
    suggestionError: workspaceQuery.error,
    retry: () => {
      assignments.retry();
      void workspaceQuery.refetch();
    },
  };
}
