import { useQuery } from '@tanstack/react-query';

export interface Backlink {
  sourceDocumentId: string;
  sourceTitle: string;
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
  return ['document-backlinks', documentId] as const;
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
