import { type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';

export type DocumentSearchResult = Omit<BackendComponents['schemas']['DocumentSearchItem'], 'sourceBlockId'> & {
  sourceBlockId: string | null;
};
export type CaptureSearchResult = Omit<BackendComponents['schemas']['CaptureSearchItem'], 'sourceUrl'> & {
  sourceUrl: string | null;
};
export type SearchResult = DocumentSearchResult | CaptureSearchResult;
export type SearchScope = 'documents' | 'captures' | 'all';
export const searchResultKey = (item: SearchResult) =>
  item.type === 'capture' ? `capture:${item.captureId}` : `document:${item.documentId}`;

export interface DocumentSearchPage {
  items: readonly SearchResult[];
  nextCursor: string | null;
}

export interface DocumentSearchFilters {
  scope?: SearchScope;
  tag?: string;
  rootDocumentId?: string;
  updatedAfter?: string;
}

export interface DocumentSearchApi {
  searchDocuments(
    query: string,
    cursor: string | null,
    signal: AbortSignal,
    filters?: DocumentSearchFilters,
  ): Promise<DocumentSearchPage>;
}

type ApiClient = ReturnType<typeof createBackendClient>;

export function normalizeDocumentSearchQuery(query: string): string {
  return query.trim();
}

export function documentSearchQueryKey(query: string, cursor: string | null, filters: DocumentSearchFilters = {}) {
  return queryKeys.search.page(query, cursor, filters);
}

export function createDocumentSearchApi(apiClient: ApiClient): DocumentSearchApi {
  return {
    async searchDocuments(query, cursor, signal, filters = {}) {
      const result = await apiClient.GET('/api/v1/search', {
        params: {
          query: {
            q: query,
            ...filters,
            ...(cursor === null ? {} : { cursor }),
          },
        },
        signal,
      });
      const page = backendData(result);
      return {
        ...page,
        items: page.items.map(item =>
          item.type === 'document'
            ? { ...item, sourceBlockId: item.sourceBlockId ?? null }
            : { ...item, sourceUrl: item.sourceUrl ?? null },
        ),
      };
    },
  };
}

interface SearchCollection {
  query: string;
  items: readonly SearchResult[];
  nextCursor: string | null;
}

function appendUniqueResults(
  current: readonly SearchResult[],
  incoming: readonly SearchResult[],
): readonly SearchResult[] {
  const documentIds = new Set(current.map(searchResultKey));
  return [
    ...current,
    ...incoming.filter(item => {
      if (documentIds.has(searchResultKey(item))) {
        return false;
      }
      documentIds.add(searchResultKey(item));
      return true;
    }),
  ];
}

export function useDocumentSearch(
  rawQuery: string,
  providedApi?: DocumentSearchApi,
  filters: DocumentSearchFilters = {},
) {
  const apiClient = useBackendClient();
  const defaultApi = useMemo(() => createDocumentSearchApi(apiClient), [apiClient]);
  const api = providedApi ?? defaultApi;
  const normalizedInput = normalizeDocumentSearchQuery(rawQuery);
  const filterKey = JSON.stringify([
    filters.scope ?? null,
    filters.tag ?? null,
    filters.rootDocumentId ?? null,
    filters.updatedAfter ?? null,
  ]);
  const normalizedFilters = useMemo(
    () => ({
      ...(filters.scope === undefined ? {} : { scope: filters.scope }),
      ...(filters.tag === undefined ? {} : { tag: filters.tag }),
      ...(filters.rootDocumentId === undefined ? {} : { rootDocumentId: filters.rootDocumentId }),
      ...(filters.updatedAfter === undefined ? {} : { updatedAfter: filters.updatedAfter }),
    }),
    [filterKey],
  );
  const inputKey = JSON.stringify([normalizedInput, filterKey]);
  const [debouncedKey, setDebouncedKey] = useState('');
  const [debouncedFilters, setDebouncedFilters] = useState<DocumentSearchFilters>({});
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
      setCollection({ query: '', items: [], nextCursor: null });
      setDebouncedQuery('');
      setDebouncedKey('');
      setCursorRequest({ query: '', cursor: null });
      return undefined;
    }
    const timeout = window.setTimeout(() => {
      setCursorRequest({ query: inputKey, cursor: null });
      setDebouncedKey(inputKey);
      setDebouncedFilters(normalizedFilters);
      setDebouncedQuery(normalizedInput);
    }, 200);
    return () => window.clearTimeout(timeout);
  }, [normalizedInput, inputKey, normalizedFilters]);

  const cursor = cursorRequest.query === debouncedKey ? cursorRequest.cursor : null;
  const query = useQuery({
    queryKey: documentSearchQueryKey(debouncedQuery, cursor, debouncedFilters),
    queryFn: ({ signal }) =>
      Object.keys(debouncedFilters).length === 0
        ? api.searchDocuments(debouncedQuery, cursor, signal)
        : api.searchDocuments(debouncedQuery, cursor, signal, debouncedFilters),
    enabled: debouncedQuery.length > 0,
  });

  useEffect(() => {
    if (debouncedQuery.length === 0 || query.data === undefined) {
      return;
    }
    const responseQuery = debouncedKey;
    const responseCursor = cursor;
    const page = query.data;
    setCollection(current => {
      const currentItems = responseCursor !== null && current.query === responseQuery ? current.items : [];
      return {
        query: responseQuery,
        items: appendUniqueResults(currentItems, page.items),
        nextCursor: page.nextCursor,
      };
    });
  }, [cursor, debouncedQuery, debouncedKey, query.data]);

  const requestMatchesInput = normalizedInput.length > 0 && inputKey === debouncedKey;
  const resultsCurrent = requestMatchesInput && collection.query === inputKey;
  const visibleCollection = normalizedInput.length > 0 ? collection : { query: '', items: [], nextCursor: null };
  const isUpdating = normalizedInput.length > 0 && !resultsCurrent;
  const initialPending =
    isUpdating && visibleCollection.items.length === 0 && (!requestMatchesInput || query.error === null);
  const loadingMore = requestMatchesInput && cursor !== null && query.isFetching;

  return {
    normalizedQuery: normalizedInput,
    items: visibleCollection.items,
    isPending: initialPending,
    isUpdating,
    isLoadingMore: loadingMore,
    error: requestMatchesInput ? query.error : null,
    hasMore: resultsCurrent && visibleCollection.nextCursor !== null,
    loadMore: () => {
      if (query.isFetching || visibleCollection.nextCursor === null || !resultsCurrent) {
        return;
      }
      setCursorRequest({ query: debouncedKey, cursor: visibleCollection.nextCursor });
    },
    retry: () => {
      void query.refetch();
    },
  };
}
