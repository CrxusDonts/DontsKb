import { createEmptyDocument } from '@dontskb/editor';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { documentTreeQueryKey } from '../../workspace/tree/use-document-tree';
import { PageCreation } from './page-creation';
import { type DocumentApi, useDocumentApi } from '../use-document';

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
  const document = await intent.create(api, {
    title: '未命名页面',
    content: createEmptyDocument(crypto.randomUUID()),
    parentId,
  });
  queryClient.setQueryData(queryKeys.documents.detail(document.id), document);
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
              search: { mode: 'edit' },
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
