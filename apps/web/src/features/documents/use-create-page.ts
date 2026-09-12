import { createEmptyDocument } from '@dontskb/editor';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { documentTreeQueryKey } from '../workspace/use-document-tree';
import { type DocumentApi, useDocumentApi } from './use-document';
import { queryKeys } from '../../app/query-keys';

export async function createPage({
  api,
  queryClient,
  parentId,
  navigate,
}: {
  api: Pick<DocumentApi, 'createDocument'>;
  queryClient: QueryClient;
  parentId: string | null;
  navigate: (documentId: string) => Promise<void>;
}) {
  const document = await api.createDocument({
    title: '未命名页面',
    content: createEmptyDocument(crypto.randomUUID()),
    parentId,
  });
  queryClient.setQueryData(queryKeys.documents.detail(document.id), document);
  await queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
  await navigate(document.id);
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
      try {
        await createPage({
          api,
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
        setError('创建页面失败，请重试。');
      } finally {
        setCreating(false);
      }
    },
    [api, creating, navigate, queryClient],
  );

  return { api, creating, createPage: createNewPage, error };
}
