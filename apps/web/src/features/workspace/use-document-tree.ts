import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import {
  type DocumentApi,
  DocumentMoveConflictError,
  type MoveDocumentInput,
} from '../documents/use-document';
import type { DocumentTreeItem } from './document-tree';

export const documentTreeQueryKey = ['document-tree'] as const;

export interface DocumentTreeMoveRequest extends MoveDocumentInput {
  optimisticItems: readonly DocumentTreeItem[];
}

export function useDocumentTree(api: DocumentApi, workspaceId?: string) {
  const queryClient = useQueryClient();
  const [moveError, setMoveError] = useState<string | null>(null);
  const treeQuery = useQuery({
    queryKey: documentTreeQueryKey,
    queryFn: () => api.listDocumentTree(),
    select: (items) => workspaceId === undefined
      ? items
      : items.filter((item) => item.workspaceId === workspaceId),
  });
  const moveMutation = useMutation({
    mutationFn: ({ optimisticItems: _optimisticItems, ...input }: DocumentTreeMoveRequest) => (
      api.moveDocument(input)
    ),
    onMutate: async ({ optimisticItems }) => {
      setMoveError(null);
      await queryClient.cancelQueries({ queryKey: documentTreeQueryKey });
      const snapshot = queryClient.getQueryData<readonly DocumentTreeItem[]>(documentTreeQueryKey);
      queryClient.setQueryData<readonly DocumentTreeItem[]>(
        documentTreeQueryKey,
        workspaceId === undefined
          ? optimisticItems
          : optimisticItems.filter((item) => item.workspaceId === workspaceId),
      );
      return { snapshot };
    },
    onError: (error, _input, context) => {
      queryClient.setQueryData(documentTreeQueryKey, context?.snapshot);
      setMoveError(error instanceof DocumentMoveConflictError
        ? '页面位置已变化，请重试'
        : '无法移动页面，请重试');
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
    },
  });

  const moveDocument = async (input: DocumentTreeMoveRequest) => {
    try {
      await moveMutation.mutateAsync(input);
    } catch {
      // Mutation callbacks restore the snapshot and expose the user-facing error.
    }
  };

  return {
    items: treeQuery.data ?? [],
    isPending: treeQuery.isPending,
    error: treeQuery.error,
    moveDocument,
    moveError,
  };
}
