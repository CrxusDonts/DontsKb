import { createApiClient } from '@dontskb/api-client';
import {
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useMemo } from 'react';

import { useApiClient } from '../../app/providers';

export interface DocumentTag {
  name: string;
  normalizedName: string;
}

export interface DocumentTagsApi {
  listWorkspaceTags(query?: string): Promise<readonly DocumentTag[]>;
  listDocumentTags(documentId: string): Promise<readonly DocumentTag[]>;
  replaceDocumentTags(documentId: string, names: readonly string[]): Promise<readonly DocumentTag[]>;
}

type ApiClient = ReturnType<typeof createApiClient>;

function requestError(error: unknown): Error {
  if (
    typeof error === 'object'
    && error !== null
    && 'detail' in error
    && typeof error.detail === 'string'
  ) {
    return new Error(error.detail);
  }
  return new Error('The tag request failed.');
}

function toDocumentTag(tag: { name: string; normalizedName: string }): DocumentTag {
  return { name: tag.name, normalizedName: tag.normalizedName };
}

export function createDocumentTagsApi(apiClient: ApiClient): DocumentTagsApi {
  return {
    async listWorkspaceTags(query) {
      const { data, error } = query === undefined || query.length === 0
        ? await apiClient.GET('/api/v1/tags')
        : await apiClient.GET('/api/v1/tags', { params: { query: { q: query } } });
      if (data === undefined) {
        throw requestError(error);
      }
      return data.items.map(toDocumentTag);
    },

    async listDocumentTags(documentId) {
      const { data, error } = await apiClient.GET('/api/v1/documents/{id}/tags', {
        params: { path: { id: documentId } },
      });
      if (data === undefined) {
        throw requestError(error);
      }
      return data.items.map(toDocumentTag);
    },

    async replaceDocumentTags(documentId, names) {
      const { data, error } = await apiClient.PUT('/api/v1/documents/{id}/tags', {
        params: { path: { id: documentId } },
        body: { names: [...names] },
      });
      if (data === undefined) {
        throw requestError(error);
      }
      return data.items.map(toDocumentTag);
    },
  };
}

function useDocumentTagsApi(providedApi?: DocumentTagsApi): DocumentTagsApi {
  const apiClient = useApiClient();
  const defaultApi = useMemo(() => createDocumentTagsApi(apiClient), [apiClient]);
  return providedApi ?? defaultApi;
}

function normalizePrefix(prefix: string): string {
  return prefix.trim().normalize('NFKC').toLocaleLowerCase();
}

function optimisticTags(names: readonly string[]): readonly DocumentTag[] {
  const byNormalizedName = new Map<string, DocumentTag>();
  for (const rawName of names) {
    const name = rawName.trim();
    const normalizedName = name.normalize('NFKC').toLocaleLowerCase();
    if (name.length > 0 && !byNormalizedName.has(normalizedName)) {
      byNormalizedName.set(normalizedName, { name, normalizedName });
    }
  }
  return [...byNormalizedName.values()];
}

export const workspaceTagsQueryRoot = ['workspace-tags'] as const;

export function workspaceTagsQueryKey(prefix: string) {
  return [...workspaceTagsQueryRoot, normalizePrefix(prefix)] as const;
}

export function documentTagsQueryKey(documentId: string) {
  return ['document-tags', documentId] as const;
}

export function documentTagsMutationKey(documentId: string) {
  return ['document-tags-mutation', documentId] as const;
}

export function useDocumentTags(
  documentId: string,
  prefix: string,
  providedApi?: DocumentTagsApi,
) {
  const api = useDocumentTagsApi(providedApi);
  const queryClient = useQueryClient();
  const normalizedPrefix = normalizePrefix(prefix);
  const documentQueryKey = documentTagsQueryKey(documentId);
  const documentMutationKey = documentTagsMutationKey(documentId);
  const activeDocumentMutations = useIsMutating({ mutationKey: documentMutationKey });
  const documentMutationStates = useMutationState({
    filters: { mutationKey: documentMutationKey },
    select: (mutation) => ({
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
    onMutate: async (names) => {
      await queryClient.cancelQueries({ queryKey: documentQueryKey });
      const snapshot = queryClient.getQueryData<readonly DocumentTag[]>(documentQueryKey);
      queryClient.setQueryData<readonly DocumentTag[]>(documentQueryKey, optimisticTags(names));
      return { snapshot };
    },
    onError: (_error, _names, context) => {
      queryClient.setQueryData(documentQueryKey, context?.snapshot);
    },
    onSuccess: (savedTags) => {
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
    saveError: latestDocumentMutation?.status === 'error'
      ? latestDocumentMutation.error
      : null,
    isSaving: activeDocumentMutations > 0 || replaceMutation.isPending,
    replaceTags: (names: readonly string[]) => replaceMutation.mutateAsync(names),
    retry: () => {
      void documentQuery.refetch();
      void workspaceQuery.refetch();
    },
  };
}
