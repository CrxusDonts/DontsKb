import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { expect, it, vi } from 'vitest';

import type { DocumentApi } from '../features/documents/use-document';
import { documentTreeQueryKey } from '../features/workspace/use-document-tree';
import { createAppRouter, createPage, DocumentWorkspace } from './app';

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: vi.fn().mockImplementation((media: string) => ({
    matches: false,
    media,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

it('mounts the interactive document editor in the workspace writing slot', async () => {
  const user = userEvent.setup();
  const document = {
    id: 'doc-test',
    workspaceId: 'workspace-1',
    title: 'Loaded from API',
    content: createEmptyDocument('block-test'),
    revision: 3,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const api: DocumentApi = {
    getDocument: async () => document,
    updateDocument: async ({ baseRevision }) => ({ revision: baseRevision + 1 }),
    createDocument: async ({ title, content }) => ({ ...document, id: 'copy-test', title, content, revision: 1 }),
    listDocumentTree: async () => [{
      id: document.id,
      workspaceId: document.workspaceId,
      title: document.title,
      parentId: null,
      sortOrder: 'a',
      revision: document.revision,
    }],
    listBacklinks: async () => [],
    moveDocument: async (input) => ({
      id: input.documentId,
      workspaceId: document.workspaceId,
      title: document.title,
      parentId: input.targetParentId,
      sortOrder: 'a',
      revision: input.baseRevision + 1,
    }),
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <DocumentWorkspace documentId="doc-test" api={api} />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('Loaded from API');
  const editor = await screen.findByRole('textbox', { name: 'Document editor' });
  await user.click(editor);
  await user.keyboard('/');

  expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeVisible();
});

it('creates below the requested parent, invalidates the tree, and then navigates', async () => {
  const document = {
    id: 'created-page',
    workspaceId: 'workspace-1',
    title: 'Untitled',
    content: createEmptyDocument('created-block'),
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const createDocument = vi.fn(async () => document);
  const api = {
    createDocument,
  } as Pick<DocumentApi, 'createDocument'>;
  const queryClient = new QueryClient();
  queryClient.setQueryData(documentTreeQueryKey, []);
  const navigate = vi.fn(async () => undefined);

  await createPage({
    api,
    queryClient,
    parentId: 'parent-page',
    navigate,
  });

  expect(createDocument).toHaveBeenCalledWith({
    title: 'Untitled',
    content: expect.objectContaining({ type: 'doc' }),
    parentId: 'parent-page',
  });
  expect(queryClient.getQueryState(documentTreeQueryKey)?.isInvalidated).toBe(true);
  expect(navigate).toHaveBeenCalledWith('created-page');
});

it('navigates from the root workspace when a server page is clicked', async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(documentTreeQueryKey, [{
    id: 'server-page',
    workspaceId: 'workspace-1',
    title: 'Server page',
    parentId: null,
    sortOrder: 'a',
    revision: 1,
  }]);
  const history = createMemoryHistory({ initialEntries: ['/'] });
  const appRouter = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  await user.click(await screen.findByRole('button', { name: 'Server page' }));

  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/server-page'));
});
