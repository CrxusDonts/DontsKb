import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { queryKeys } from '../../app/query-keys';
import type { DocumentTreeItem } from './document-contract';
import type { DocumentApi } from './use-document';

export interface DocumentTreeState {
  items: readonly DocumentTreeItem[];
  isPending: boolean;
  error: Error | null;
  retry: () => void;
}

const emptyTree: readonly DocumentTreeItem[] = [];

export function documentTreeQueryOptions(api: Pick<DocumentApi, 'listDocumentTree'>) {
  return {
    queryKey: queryKeys.documents.tree,
    queryFn: () => api.listDocumentTree(),
    staleTime: 30_000,
  };
}

export function treeItemsForWorkspace(items: readonly DocumentTreeItem[], workspaceId?: string) {
  return workspaceId === undefined
    ? items
    : items.filter(item => item.ownerId === undefined || item.ownerId === workspaceId);
}

export function useDocumentTree(
  api: Pick<DocumentApi, 'listDocumentTree'>,
  { workspaceId, enabled = true }: { workspaceId?: string | undefined; enabled?: boolean } = {},
): DocumentTreeState {
  const tree = useQuery({
    ...documentTreeQueryOptions(api),
    enabled,
    select: useCallback(
      (items: readonly DocumentTreeItem[]) => treeItemsForWorkspace(items, workspaceId),
      [workspaceId],
    ),
  });
  return {
    items: tree.data ?? emptyTree,
    isPending: tree.isPending,
    error: tree.error,
    retry: () => {
      void tree.refetch();
    },
  };
}
