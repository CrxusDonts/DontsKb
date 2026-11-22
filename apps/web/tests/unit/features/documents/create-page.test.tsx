import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { queryKeys } from '../../../../src/app/query-keys';
import { PageCreation } from '../../../../src/features/documents/creation/page-creation';
import { createPage } from '../../../../src/features/documents/creation/use-create-page';
import type { DocumentTreeItem } from '../../../../src/features/workspace/tree/document-tree';

it('retries navigation using confirmed creation receipt after remount', async () => {
  const key = `navigation-${crypto.randomUUID()}`;
  const api = { createDocument: vi.fn().mockResolvedValue({ id: 'created' }) };
  const navigate = vi.fn().mockRejectedValueOnce(new Error('navigation failed')).mockResolvedValue(undefined);
  const options = { api, queryClient: new QueryClient(), parentId: null, navigate };
  await expect(createPage({ ...options, intent: new PageCreation(key) })).rejects.toThrow('navigation failed');
  await createPage({ ...options, intent: new PageCreation(key) });
  expect(api.createDocument).toHaveBeenCalledTimes(1);
  expect(navigate).toHaveBeenCalledTimes(2);
});

it('retries receipt cleanup without creating another page', async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('cleanup failed');
      })
      .mockImplementation((key: string) => data.delete(key)),
  };
  const api = { createDocument: vi.fn().mockResolvedValue({ id: 'created' }) };
  const options = {
    api,
    queryClient: new QueryClient(),
    parentId: null,
    navigate: vi.fn().mockResolvedValue(undefined),
  };
  await expect(createPage({ ...options, intent: new PageCreation('cleanup', storage) })).rejects.toThrow(
    'cleanup failed',
  );
  await createPage({ ...options, intent: new PageCreation('cleanup', storage) });
  expect(api.createDocument).toHaveBeenCalledTimes(1);
});

it('optimistically appends the created page to the cached sidebar tree before refetch finishes', async () => {
  const queryClient = new QueryClient();
  const existing: DocumentTreeItem[] = [
    { id: 'doc-1', title: '已有页面', parentId: null, position: 2, sortOrder: '00000002', manualSortOrder: true },
  ];
  queryClient.setQueryData(queryKeys.documents.tree, existing);
  const api = {
    createDocument: vi.fn().mockResolvedValue({
      id: 'doc-2',
      ownerId: 'owner-1',
      title: '未命名页面',
      revision: 1,
    }),
  };
  await createPage({
    api,
    queryClient,
    parentId: null,
    navigate: vi.fn().mockResolvedValue(undefined),
    intent: new PageCreation(`optimistic-${crypto.randomUUID()}`),
  });
  const cached = queryClient.getQueryData<readonly DocumentTreeItem[]>(queryKeys.documents.tree);
  expect(cached?.map(item => item.id)).toEqual(['doc-1', 'doc-2']);
  expect(cached?.[1]).toEqual({
    id: 'doc-2',
    ownerId: 'owner-1',
    title: '未命名页面',
    parentId: null,
    position: 3,
    sortOrder: '00000003',
    manualSortOrder: true,
    revision: 1,
  });
  expect(cached?.[1]).not.toHaveProperty('workspaceId');
});
