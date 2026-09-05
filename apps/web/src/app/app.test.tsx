import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { expect, it, vi } from 'vitest';

import type { DocumentApi } from '../features/documents/use-document';
import { backlinksQueryKey } from '../features/documents/use-backlinks';
import { documentSearchQueryKey } from '../features/search/use-document-search';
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

Object.defineProperty(Element.prototype, 'scrollIntoView', {
  configurable: true,
  value: vi.fn(),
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

it('opens a direct root query after auth and mirrors input with history replacement', async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(documentSearchQueryKey('架构', null), { items: [], nextCursor: null });
  queryClient.setQueryData(documentSearchQueryKey('知识组织', null), { items: [], nextCursor: null });
  const history = createMemoryHistory({ initialEntries: ['/?q=架构'] });
  const historyActions: string[] = [];
  history.subscribe(({ action }) => historyActions.push(action.type));
  const appRouter = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  const search = await screen.findByRole('combobox', { name: '搜索页面' });
  expect(search).toHaveValue('架构');
  expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();

  await act(async () => {
    await appRouter.navigate({ to: '/', search: {}, replace: true });
  });
  await waitFor(() => expect(search).toHaveValue(''));
  expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();

  await user.type(search, '知识组织');
  await waitFor(() => expect(appRouter.state.location.search).toEqual({ q: '知识组织' }));
  expect(history.length).toBe(1);
  expect(historyActions.at(-1)).toBe('REPLACE');
});

it('opens a direct document query and preserves its block while replacing q', async () => {
  const user = userEvent.setup();
  const documentId = 'document-with-query';
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(['document', documentId], {
    id: documentId,
    workspaceId: 'workspace-1',
    title: 'Document route',
    content: createEmptyDocument('source-block'),
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  });
  queryClient.setQueryData(documentTreeQueryKey, []);
  queryClient.setQueryData(backlinksQueryKey(documentId), []);
  queryClient.setQueryData(documentSearchQueryKey('架构', null), { items: [], nextCursor: null });
  queryClient.setQueryData(documentSearchQueryKey('认证', null), { items: [], nextCursor: null });
  const history = createMemoryHistory({
    initialEntries: [`/documents/${documentId}?block=source-block&q=架构`],
  });
  const actions: string[] = [];
  history.subscribe(({ action }) => actions.push(action.type));
  const appRouter = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  const search = await screen.findByRole('combobox', { name: '搜索页面' });
  expect(search).toHaveValue('架构');
  await user.clear(search);
  await user.type(search, '认证');

  await waitFor(() => expect(appRouter.state.location.search).toEqual({
    block: 'source-block',
    q: '认证',
  }));
  expect(actions.at(-1)).toBe('REPLACE');
});

it('clears q and carries a search result block into document navigation', async () => {
  const user = userEvent.setup();
  const searchResult = {
    documentId: 'target-document',
    title: 'Architecture notes',
    snippet: 'Architecture context',
    sourceBlockId: 'architecture-block',
    matchedBy: 'body' as const,
    score: 8,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(documentSearchQueryKey('architecture', null), {
    items: [searchResult],
    nextCursor: null,
  });
  queryClient.setQueryData(['document', searchResult.documentId], {
    id: searchResult.documentId,
    workspaceId: 'workspace-1',
    title: searchResult.title,
    content: createEmptyDocument(searchResult.sourceBlockId),
    revision: 1,
    updatedAt: searchResult.updatedAt,
  });
  queryClient.setQueryData(documentTreeQueryKey, []);
  const history = createMemoryHistory({ initialEntries: ['/?q=architecture'] });
  const appRouter = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  const search = await screen.findByRole('combobox', { name: '搜索页面' });
  expect(await screen.findByRole('option', { name: /Architecture notes/ })).toBeVisible();
  await user.click(search);
  await user.keyboard('{ArrowDown}{Enter}');

  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/target-document'));
  expect(appRouter.state.location.search).toEqual({ block: 'architecture-block' });
});

it('clears q without inventing a block for a document-level search result', async () => {
  const user = userEvent.setup();
  const searchResult = {
    documentId: 'document-level-result',
    title: 'Workspace overview',
    snippet: 'Workspace context',
    sourceBlockId: null,
    matchedBy: 'title' as const,
    score: 10,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(documentSearchQueryKey('workspace', null), {
    items: [searchResult],
    nextCursor: null,
  });
  queryClient.setQueryData(['document', searchResult.documentId], {
    id: searchResult.documentId,
    workspaceId: 'workspace-1',
    title: searchResult.title,
    content: createEmptyDocument('overview-block'),
    revision: 1,
    updatedAt: searchResult.updatedAt,
  });
  queryClient.setQueryData(documentTreeQueryKey, []);
  const history = createMemoryHistory({ initialEntries: ['/?q=workspace'] });
  const appRouter = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  const search = await screen.findByRole('combobox', { name: '搜索页面' });
  expect(await screen.findByRole('option', { name: /Workspace overview/ })).toBeVisible();
  await user.click(search);
  await user.keyboard('{ArrowDown}{Enter}');

  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/document-level-result'));
  expect(appRouter.state.location.search).toEqual({});
});
