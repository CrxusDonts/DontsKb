import { createApiClient } from '@dontskb/api-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { useApiClient } from '../../app/providers';

export interface DocumentSearchResult {
  documentId: string;
  title: string;
  snippet: string;
  sourceBlockId: string | null;
  matchedBy: 'title' | 'tag' | 'body';
  score: number;
  updatedAt: string;
}

export interface DocumentSearchPage {
  items: readonly DocumentSearchResult[];
  nextCursor: string | null;
}

export interface DocumentSearchApi {
  searchDocuments(
    query: string,
    cursor: string | null,
    signal: AbortSignal,
  ): Promise<DocumentSearchPage>;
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
  return new Error('The search request failed.');
}

export function normalizeDocumentSearchQuery(query: string): string {
  return query.trim().normalize('NFKC');
}

export function documentSearchQueryKey(query: string, cursor: string | null) {
  return ['document-search', query, cursor] as const;
}

export function createDocumentSearchApi(apiClient: ApiClient): DocumentSearchApi {
  return {
    async searchDocuments(query, cursor, signal) {
      const { data, error } = await apiClient.GET('/api/v1/search', {
        params: {
          query: {
            q: query,
            ...(cursor === null ? {} : { cursor }),
          },
        },
        signal,
      });
      if (data === undefined) {
        throw requestError(error);
      }
      return data;
    },
  };
}

interface SearchCollection {
  query: string;
  items: readonly DocumentSearchResult[];
  nextCursor: string | null;
}

function appendUniqueResults(
  current: readonly DocumentSearchResult[],
  incoming: readonly DocumentSearchResult[],
): readonly DocumentSearchResult[] {
  const documentIds = new Set(current.map((item) => item.documentId));
  return [
    ...current,
    ...incoming.filter((item) => {
      if (documentIds.has(item.documentId)) {
        return false;
      }
      documentIds.add(item.documentId);
      return true;
    }),
  ];
}

export function useDocumentSearch(rawQuery: string, providedApi?: DocumentSearchApi) {
  const apiClient = useApiClient();
  const defaultApi = useMemo(() => createDocumentSearchApi(apiClient), [apiClient]);
  const api = providedApi ?? defaultApi;
  const normalizedInput = normalizeDocumentSearchQuery(rawQuery);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [cursorRequest, setCursorRequest] = useState<{ query: string; cursor: string | null }>({
    query: '',
    cursor: null,
  });
  const [collection, setCollection] = useState<SearchCollection>({
    query: '',
    items: [],
    nextCursor: null,
  });

  useEffect(() => {
    if (normalizedInput.length === 0) {
      setDebouncedQuery('');
      setCursorRequest({ query: '', cursor: null });
      return undefined;
    }
    const timeout = window.setTimeout(() => {
      setCursorRequest({ query: normalizedInput, cursor: null });
      setDebouncedQuery(normalizedInput);
    }, 200);
    return () => window.clearTimeout(timeout);
  }, [normalizedInput]);

  const cursor = cursorRequest.query === debouncedQuery ? cursorRequest.cursor : null;
  const query = useQuery({
    queryKey: documentSearchQueryKey(debouncedQuery, cursor),
    queryFn: ({ signal }) => api.searchDocuments(debouncedQuery, cursor, signal),
    enabled: debouncedQuery.length > 0,
  });

  useEffect(() => {
    if (debouncedQuery.length === 0 || query.data === undefined) {
      return;
    }
    const responseQuery = debouncedQuery;
    const responseCursor = cursor;
    const page = query.data;
    setCollection((current) => {
      const currentItems = responseCursor !== null && current.query === responseQuery
        ? current.items
        : [];
      return {
        query: responseQuery,
        items: appendUniqueResults(currentItems, page.items),
        nextCursor: page.nextCursor,
      };
    });
  }, [cursor, debouncedQuery, query.data]);

  const requestMatchesInput = normalizedInput.length > 0 && normalizedInput === debouncedQuery;
  const visibleCollection = requestMatchesInput && collection.query === debouncedQuery
    ? collection
    : { query: debouncedQuery, items: [], nextCursor: null };
  const initialPending = requestMatchesInput
    ? query.isPending && visibleCollection.items.length === 0
    : normalizedInput.length > 0;
  const loadingMore = requestMatchesInput
    && cursor !== null
    && query.isFetching;

  return {
    normalizedQuery: normalizedInput,
    items: visibleCollection.items,
    isPending: initialPending,
    isLoadingMore: loadingMore,
    error: requestMatchesInput ? query.error : null,
    hasMore: visibleCollection.nextCursor !== null,
    loadMore: () => {
      if (
        query.isFetching
        || visibleCollection.nextCursor === null
        || !requestMatchesInput
      ) {
        return;
      }
      setCursorRequest({ query: debouncedQuery, cursor: visibleCollection.nextCursor });
    },
    retry: () => {
      void query.refetch();
    },
  };
}
