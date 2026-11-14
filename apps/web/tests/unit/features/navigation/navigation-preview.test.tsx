import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import { FavoritePages } from '../../../../src/features/navigation/favorite-pages';
import { DocumentBreadcrumbs } from '../../../../src/features/workspace/navigation/document-breadcrumbs';

vi.mock('../../../../src/features/navigation/use-document-navigation', () => ({
  useDocumentNavigation: () => ({
    error: null,
    favorites: [{ documentId: 'parent', title: '未命名页面', previewText: '可辨认的父页。后文。' }],
  }),
}));
it('renders cold public previews in favorites and parent paths without fetching document bodies', async () => {
  const getDocument = vi.fn();
  const api = {
    listDocumentTree: async () => [
      {
        id: 'parent',
        workspaceId: 'workspace',
        title: '未命名页面',
        previewText: '可辨认的父页。后文。',
        parentId: null,
        revision: 1,
        sortOrder: 'a0',
      },
      { id: 'child', workspaceId: 'workspace', title: 'Child', parentId: 'parent', revision: 1, sortOrder: 'a1' },
    ],
    getDocument,
  } as unknown as DocumentApi;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FavoritePages workspaceId="workspace" />
      <DocumentBreadcrumbs title="Child" currentId="child" workspaceId="workspace" api={api} onOpen={() => undefined} />
    </QueryClientProvider>,
  );
  await screen.findByRole('navigation', { name: '当前位置' });
  expect(screen.getAllByRole('button', { name: '可辨认的父页。' })).toHaveLength(2);
  expect(getDocument).not.toHaveBeenCalled();
});
