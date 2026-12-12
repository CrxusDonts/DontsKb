import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import type { DocumentTreeItem } from '../../documents/document-contract';
import { documentMutations } from '../../documents/editing/document-mutations';
import { type DocumentApi, DocumentMoveConflictError, type MoveDocumentInput } from '../../documents/use-document';
import { treeItemsForWorkspace, useDocumentTree } from '../../documents/use-document-tree';

export interface DocumentTreeMoveRequest extends MoveDocumentInput {
  optimisticItems: readonly DocumentTreeItem[];
}

export function usePageTree(api: DocumentApi, workspaceId?: string, coordinateMove?: DocumentApi['moveDocument']) {
  const queryClient = useQueryClient();
  const [moveError, setMoveError] = useState<string | null>(null);
  const tree = useDocumentTree(api, { workspaceId });
  const moveMutation = useMutation({
    mutationFn: ({ optimisticItems: _optimisticItems, ...input }: DocumentTreeMoveRequest) =>
      coordinateMove === undefined ? api.moveDocument(input) : coordinateMove(input),
    onMutate: async ({ documentId, optimisticItems }) => {
      setMoveError(null);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: queryKeys.documents.tree }),
        queryClient.cancelQueries({ queryKey: queryKeys.documents.detail(documentId) }),
      ]);
      const snapshot = queryClient.getQueryData<readonly DocumentTreeItem[]>(queryKeys.documents.tree);
      queryClient.setQueryData<readonly DocumentTreeItem[]>(
        queryKeys.documents.tree,
        treeItemsForWorkspace(optimisticItems, workspaceId),
      );
      return { snapshot };
    },
    onError: (error, _input, context) => {
      queryClient.setQueryData(queryKeys.documents.tree, context?.snapshot);
      setMoveError(error instanceof DocumentMoveConflictError ? '页面位置已变化，请重试' : '无法移动页面，请重试');
    },
    onSuccess: nodes => {
      queryClient.setQueryData<readonly DocumentTreeItem[]>(queryKeys.documents.tree, nodes);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents.tree });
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

  return { ...tree, moveDocument, moveError };
}
