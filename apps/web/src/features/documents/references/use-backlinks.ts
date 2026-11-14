import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../../app/query-keys';

export interface Backlink {
  sourceDocumentId: string;
  sourceTitle: string;
  sourceExcerpt?: string;
  sourceBlockId: string;
  targetBlockId: string | null;
}

export interface BacklinksApi {
  listBacklinks(documentId: string): Promise<readonly Backlink[]>;
}

export interface BacklinksState {
  items: readonly Backlink[];
  isPending: boolean;
  error: Error | null;
  retry: () => void;
}

export function backlinksQueryKey(documentId: string) {
  return queryKeys.documents.backlinks(documentId);
}

export function useBacklinks(documentId: string, api: BacklinksApi): BacklinksState {
  const query = useQuery({
    queryKey: backlinksQueryKey(documentId),
    queryFn: () => api.listBacklinks(documentId),
  });

  return {
    items: query.data ?? [],
    isPending: query.isPending,
    error: query.error,
    retry: () => {
      void query.refetch();
    },
  };
}
