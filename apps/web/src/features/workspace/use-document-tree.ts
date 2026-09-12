import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { documentMutations } from '../documents/document-mutations';
import {
  type DocumentApi,
  DocumentMoveConflictError,
  type MoveDocumentInput,
  type DocumentSnapshot,
} from '../documents/use-document';
import { queryKeys } from '../../app/query-keys';
import type { DocumentTreeItem } from './document-tree';

export const documentTreeQueryKey = queryKeys.documents.tree;

export interface DocumentTreeMoveRequest extends MoveDocumentInput {
  optimisticItems: readonly DocumentTreeItem[];
}

export function useDocumentTree(api: DocumentApi, workspaceId?: string, coordinateMove?: DocumentApi['moveDocument']) {
  const queryClient = useQueryClient();
  const [moveError, setMoveError] = useState<string | null>(null);
  const treeQuery = useQuery({
    queryKey: documentTreeQueryKey,
    queryFn: () => api.listDocumentTree(),
    select: useCallback(
      (items: readonly DocumentTreeItem[]) =>
        workspaceId === undefined ? items : items.filter(item => item.workspaceId === workspaceId),
      [workspaceId],
    ),
    staleTime: 30_000,
  });
  const moveMutation = useMutation({
    mutationFn: ({ optimisticItems: _optimisticItems, ...input }: DocumentTreeMoveRequest) =>
      coordinateMove === undefined ? api.moveDocument(input) : coordinateMove(input),
    onMutate: async ({ documentId, optimisticItems }) => {
      setMoveError(null);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: documentTreeQueryKey }),
        queryClient.cancelQueries({ queryKey: queryKeys.documents.detail(documentId) }),
      ]);
      const snapshot = queryClient.getQueryData<readonly DocumentTreeItem[]>(documentTreeQueryKey);
      queryClient.setQueryData<readonly DocumentTreeItem[]>(
        documentTreeQueryKey,
        workspaceId === undefined ? optimisticItems : optimisticItems.filter(item => item.workspaceId === workspaceId),
      );
      return { snapshot };
    },
    onError: (error, _input, context) => {
      queryClient.setQueryData(documentTreeQueryKey, context?.snapshot);
      setMoveError(error instanceof DocumentMoveConflictError ? '页面位置已变化，请重试' : '无法移动页面，请重试');
    },
    onSuccess: moved => {
      queryClient.setQueryData<DocumentSnapshot>(['document', moved.id], cached =>
        cached !== undefined && cached.revision > moved.revision ? cached : moved,
      );
      queryClient.setQueryData<readonly DocumentTreeItem[]>(documentTreeQueryKey, items =>
        items?.map(item =>
          item.id !== moved.id
            ? item
            : item.revision > moved.revision
              ? { ...moved, revision: item.revision, title: item.title }
              : moved,
        ),
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
    },
  });

  const moveDocument = (input: DocumentTreeMoveRequest) =>
    documentMutations(queryClient).run(input.documentId, async () => {
      try {
        await moveMutation.mutateAsync(input);
      } catch {
        // Mutation callbacks restore the snapshot and expose the user-facing error.
      }
    });

  return {
    items: treeQuery.data ?? [],
    isPending: treeQuery.isPending,
    error: treeQuery.error,
    retry: () => {
      void treeQuery.refetch();
    },
    moveDocument,
    moveError,
  };
}
