import { BackendApiError, backendData, createBackendClient } from '@dontskb/api-client';
import { useIsMutating, useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useBackendClient } from '../../../app/providers';
import { queryKeys } from '../../../app/query-keys';

export interface DocumentTag {
  id?: string;
  name: string;
  normalizedName: string;
}

export interface DocumentTagsApi {
  listWorkspaceTags(query?: string): Promise<readonly DocumentTag[]>;
  listDocumentTags(documentId: string): Promise<readonly DocumentTag[]>;
  replaceDocumentTags(documentId: string, names: readonly string[]): Promise<readonly DocumentTag[]>;
}

type ApiClient = ReturnType<typeof createBackendClient>;

function toDocumentTag(tag: { id: string; name: string }): DocumentTag {
  return { id: tag.id, name: tag.name, normalizedName: tag.name.toLowerCase() };
}
export function createDocumentTagsApi(apiClient: ApiClient): DocumentTagsApi {
  return {
    async listWorkspaceTags(query) {
      const items = backendData(await apiClient.GET('/api/v1/tags', { params: { query: { limit: 100 } } }));
      const prefix = query?.trim() ?? '';
      const matches = items.filter(tag => tag.name.toLowerCase().startsWith(prefix.toLowerCase()));
      if (prefix && !matches.some(tag => tag.name.toLowerCase() === prefix.toLowerCase())) {
        const exact = await apiClient.GET('/api/v1/tags/by-name', { params: { query: { name: prefix } } });
        if (exact.response.status !== 404) matches.push(backendData(exact));
      }
      return matches.map(toDocumentTag);
    },
    async listDocumentTags(documentId) {
      return backendData(
        await apiClient.GET('/api/v1/documents/{id}/tags', { params: { path: { id: documentId } } }),
      ).map(toDocumentTag);
    },
    async replaceDocumentTags(documentId, names) {
      const ids: string[] = [];
      for (const rawName of names) {
        const name = rawName.trim();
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
  return prefix.trim().toLocaleLowerCase();
}

function optimisticTags(names: readonly string[]): readonly DocumentTag[] {
  const byNormalizedName = new Map<string, DocumentTag>();
  for (const rawName of names) {
    const name = rawName.trim();
    const normalizedName = name.toLocaleLowerCase();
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

export function useDocumentTags(documentId: string, prefix: string, providedApi?: DocumentTagsApi) {
  const api = useDocumentTagsApi(providedApi);
  const queryClient = useQueryClient();
  const normalizedPrefix = normalizePrefix(prefix);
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
  });
  const workspaceQuery = useQuery({
    queryKey: workspaceTagsQueryKey(normalizedPrefix),
    queryFn: () => api.listWorkspaceTags(normalizedPrefix || undefined),
  });
  const replaceMutation = useMutation({
    mutationKey: documentMutationKey,
    mutationFn: (names: readonly string[]) => api.replaceDocumentTags(documentId, names),
    onMutate: async names => {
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
      ]);
    },
  });

  return {
    items: documentQuery.data ?? [],
    suggestions: workspaceQuery.data ?? [],
    isPending: documentQuery.isPending,
    suggestionsPending: workspaceQuery.isPending,
    error: documentQuery.error,
    suggestionError: workspaceQuery.error,
    saveError: latestDocumentMutation?.status === 'error' ? latestDocumentMutation.error : null,
    isSaving: activeDocumentMutations > 0 || replaceMutation.isPending,
    replaceTags: (names: readonly string[]) => replaceMutation.mutateAsync(names),
    retry: () => {
      void documentQuery.refetch();
      void workspaceQuery.refetch();
    },
  };
}
