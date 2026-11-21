import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import type { DocumentTreeItem } from '../../workspace/tree/document-tree';
import { documentTreeQueryKey } from '../../workspace/tree/use-document-tree';
import { type DocumentApi, useDocumentApi } from '../use-document';
import { PageCreation } from './page-creation';

export { documentTreeQueryKey } from '../../workspace/tree/use-document-tree';

export async function createPage({
  api,
  queryClient,
  parentId,
  navigate,
  intent = new PageCreation(`new:${parentId ?? 'root'}`),
}: {
  intent?: PageCreation;
  api: Pick<DocumentApi, 'createDocument' | 'creationScope'>;
  queryClient: QueryClient;
  parentId: string | null;
  navigate: (documentId: string) => Promise<void>;
}) {
  const { createEmptyDocument } = await import('@dontskb/editor');
  const document = await intent.create(api, {
    title: '未命名页面',
    content: createEmptyDocument(crypto.randomUUID()),
    parentId,
  });
  queryClient.setQueryData(queryKeys.documents.detail(document.id), document);
  queryClient.setQueryData<readonly DocumentTreeItem[] | undefined>(documentTreeQueryKey, current => {
    if (!Array.isArray(current) || current.some(item => item.id === document.id)) return current;
    const siblingPositions = current
      .filter(item => item.parentId === parentId)
      .map(item => (typeof item.position === 'number' ? item.position : Number(item.sortOrder) || 0));
    const nextPosition = siblingPositions.length > 0 ? Math.max(...siblingPositions) + 1 : 0;
    const optimisticItem: DocumentTreeItem = {
      id: document.id,
      ...(document.ownerId === undefined ? {} : { ownerId: document.ownerId, workspaceId: document.ownerId }),
      title: document.title,
      parentId,
      position: nextPosition,
      sortOrder: String(nextPosition).padStart(8, '0'),
      manualSortOrder: true,
      revision: document.revision,
    };
    return [...current, optimisticItem];
  });
  await navigate(document.id);
  intent.finish();
  void queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
}

export function useCreatePage(providedApi?: DocumentApi) {
  const api = useDocumentApi(providedApi);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createNewPage = useCallback(
    async (parentId: string | null) => {
      if (creating) {
        return;
      }
      setCreating(true);
      setError(null);
      const intent = new PageCreation(`new:${parentId ?? 'root'}`);
      try {
        await createPage({
          api,
          intent,
          queryClient,
          parentId,
          navigate: async documentId => {
            await navigate({
              to: '/documents/$documentId',
              params: { documentId },
            });
          },
        });
      } catch {
        setError(intent.confirmed ? '页面已创建，但未能打开。请重试打开。' : '创建结果尚未确认，请重试。');
      } finally {
        setCreating(false);
      }
    },
    [api, creating, navigate, queryClient],
  );

  return { api, creating, createPage: createNewPage, error };
}
