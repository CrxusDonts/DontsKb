import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserHistory, createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, it, vi } from 'vitest';

import type { DocumentApi } from '../features/documents/use-document';
import type { AssetApi } from '../features/assets/asset-api';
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
  value: () => undefined,
});

let browserHistoryForCleanup: ReturnType<typeof createBrowserHistory> | undefined;

afterEach(() => {
  browserHistoryForCleanup?.destroy();
  browserHistoryForCleanup = undefined;
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

function longDocument(targetBlockId: string): EditorDocument {
  return {
    type: 'doc',
    content: Array.from({ length: 48 }, (_, index) => ({
      type: 'paragraph',
      attrs: { blockId: index === 32 ? targetBlockId : `long-block-${index}` },
      content: [{ type: 'text', text: `Long document paragraph ${index}` }],
    })),
  };
}

function waitForQueryNavigation(router: ReturnType<typeof createAppRouter>) {
  return new Promise<void>((resolve) => {
    const unsubscribe = router.subscribe('onRendered', (event) => {
      if (event.hrefChanged && !event.pathChanged) {
        unsubscribe();
        resolve();
      }
    });
  });
}

function navigationDocument(id: string, title: string) {
  return {
    id,
    workspaceId: 'workspace-1',
    title,
    content: createEmptyDocument(`${id}-block`),
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
}

function seedNavigationDocuments(queryClient: QueryClient) {
  const first = navigationDocument('history-a', 'History A');
  const second = navigationDocument('history-b', 'History B');
  queryClient.setQueryData(['document', first.id], first);
  queryClient.setQueryData(['document', second.id], second);
  queryClient.setQueryData(backlinksQueryKey(first.id), []);
  queryClient.setQueryData(backlinksQueryKey(second.id), []);
  queryClient.setQueryData(documentTreeQueryKey, [first, second].map((document, index) => ({
    id: document.id,
    workspaceId: document.workspaceId,
    title: document.title,
    parentId: null,
    sortOrder: String(index),
    revision: document.revision,
  })));
}

function deferredAssetApi() {
  const signals: AbortSignal[] = [];
  const api: AssetApi = {
    upload: (_file, signal) => {
      if (signal !== undefined) signals.push(signal);
      return new Promise(() => undefined);
    },
  };
  return { api, signals };
}

async function startPendingImage() {
  await screen.findByRole('textbox', { name: 'Document editor' });
  const picker = document.querySelector<HTMLInputElement>('input[data-asset-kind="image"]');
  expect(picker).not.toBeNull();
  await userEvent.upload(picker!, new File(['png'], 'pending.png', { type: 'image/png' }));
  expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
}

it('blocks browser back and forward while an upload owns file bytes, then disposes accepted uploads', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  window.history.replaceState(null, '', '/documents/history-a');
  const history = createBrowserHistory();
  browserHistoryForCleanup = history;
  history.push('/documents/history-b');
  history.flush();
  const uploads = deferredAssetApi();
  const appRouter = createAppRouter({
    history,
    assetApi: uploads.api,
    sessionAuth: { hasSession: async () => true },
  });
  const confirm = vi.spyOn(window, 'confirm');
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('History B');
  await startPendingImage();
  expect(uploads.signals[0]?.aborted).toBe(false);

  confirm.mockReturnValueOnce(false);
  history.back();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-b'));
  expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
  expect(uploads.signals[0]?.aborted).toBe(false);

  confirm.mockReturnValueOnce(true);
  history.back();
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
  expect(uploads.signals[0]?.aborted).toBe(true);

  await startPendingImage();
  expect(uploads.signals[1]?.aborted).toBe(false);
  confirm.mockReturnValueOnce(false);
  history.forward();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
  expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
  expect(uploads.signals[1]?.aborted).toBe(false);

  confirm.mockReturnValueOnce(true);
  history.forward();
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-b'));
  expect(uploads.signals[1]?.aborted).toBe(true);
  expect(confirm).toHaveBeenCalledTimes(4);

  rendered.unmount();
});

it('prompts once for an explicit page switch with an unfinished upload', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const history = createMemoryHistory({ initialEntries: ['/documents/history-b'] });
  const uploads = deferredAssetApi();
  const appRouter = createAppRouter({
    history,
    assetApi: uploads.api,
    sessionAuth: { hasSession: async () => true },
  });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('History B');
  await startPendingImage();

  await userEvent.click(screen.getByRole('button', { name: 'History A' }));

  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
  expect(confirm).toHaveBeenCalledExactlyOnceWith(
    '文件尚未完成上传，离开此页面将取消上传。确定要离开吗？',
  );
  expect(uploads.signals[0]?.aborted).toBe(true);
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
      ...document,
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
  const navigate = vi.spyOn(appRouter, 'navigate');
  const scrollTo = vi.spyOn(window, 'scrollTo');

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  const search = await screen.findByRole('combobox', { name: '搜索页面' });
  expect(search).toHaveValue('架构');
  expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();

  navigate.mockClear();
  scrollTo.mockClear();

  const retyped = waitForQueryNavigation(appRouter);
  fireEvent.change(search, { target: { value: '知识组织' } });
  await retyped;
  expect(appRouter.state.location.search).toEqual({ q: '知识组织' });
  expect.soft(scrollTo).not.toHaveBeenCalled();
  expect.soft(navigate).toHaveBeenLastCalledWith(expect.objectContaining({
    to: '/',
    search: { q: '知识组织' },
    replace: true,
    resetScroll: false,
  }));
  expect(history.length).toBe(1);
  expect(historyActions.at(-1)).toBe('REPLACE');

  navigate.mockClear();
  scrollTo.mockClear();
  const closed = waitForQueryNavigation(appRouter);
  await user.keyboard('{Escape}');
  await closed;
  expect(appRouter.state.location.search).toEqual({});
  expect.soft(scrollTo).not.toHaveBeenCalled();
  expect.soft(navigate).toHaveBeenLastCalledWith(expect.objectContaining({
    to: '/',
    search: {},
    replace: true,
    resetScroll: false,
  }));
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
    content: longDocument('source-block'),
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
  const navigate = vi.spyOn(appRouter, 'navigate');
  const scrollTo = vi.spyOn(window, 'scrollTo');

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  const search = await screen.findByRole('combobox', { name: '搜索页面' });
  expect(search).toHaveValue('架构');
  navigate.mockClear();
  scrollTo.mockClear();
  const retyped = waitForQueryNavigation(appRouter);
  fireEvent.change(search, { target: { value: '认证' } });
  await retyped;

  expect(appRouter.state.location.search).toEqual({
    block: 'source-block',
    q: '认证',
  });
  expect.soft(scrollTo).not.toHaveBeenCalled();
  expect.soft(navigate).toHaveBeenLastCalledWith(expect.objectContaining({
    to: '/documents/$documentId',
    params: { documentId },
    search: { block: 'source-block', q: '认证' },
    replace: true,
    resetScroll: false,
  }));
  expect(actions.at(-1)).toBe('REPLACE');

  navigate.mockClear();
  scrollTo.mockClear();
  const closed = waitForQueryNavigation(appRouter);
  await user.keyboard('{Escape}');
  await closed;
  expect(appRouter.state.location.search).toEqual({ block: 'source-block' });
  expect(scrollTo).not.toHaveBeenCalled();
  expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({
    to: '/documents/$documentId',
    params: { documentId },
    search: { block: 'source-block' },
    replace: true,
    resetScroll: false,
  }));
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

it.each(['search result', 'backlink'] as const)('recenters and flashes the same block for each explicit %s navigation without resetting to the top', async (entryPoint) => {
  const user = userEvent.setup();
  const documentId = `repeated-${entryPoint.replace(' ', '-')}`;
  const targetBlockId = 'repeated-target';
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(['document', documentId], {
    id: documentId,
    workspaceId: 'workspace-1',
    title: 'Architecture notes',
    content: longDocument(targetBlockId),
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  });
  queryClient.setQueryData(documentTreeQueryKey, []);
  queryClient.setQueryData(backlinksQueryKey(documentId), [{
    sourceDocumentId: documentId,
    sourceTitle: 'Architecture backlink',
    sourceBlockId: targetBlockId,
    targetBlockId: 'long-block-0',
  }]);
  queryClient.setQueryData(documentSearchQueryKey('architecture', null), {
    items: [{
      documentId,
      title: 'Architecture notes',
      snippet: 'Architecture context',
      sourceBlockId: targetBlockId,
      matchedBy: 'body',
      score: 8,
      updatedAt: '2026-09-05T00:00:00.000Z',
    }],
    nextCursor: null,
  });
  const history = createMemoryHistory({ initialEntries: [`/documents/${documentId}`] });
  const appRouter = createAppRouter({ history, sessionAuth: { hasSession: async () => true } });
  const scrollTo = vi.spyOn(window, 'scrollTo');
  render(<QueryClientProvider client={queryClient}><RouterProvider router={appRouter} /></QueryClientProvider>);
  const editor = await screen.findByRole('textbox', { name: 'Document editor' });
  const target = editor.querySelector<HTMLElement>(`[data-blockid="${targetBlockId}"]`)!;
  const scrollTarget = vi.spyOn(target, 'scrollIntoView');
  scrollTarget.mockClear();

  const openTarget = async () => {
    if (entryPoint === 'search result') {
      await user.click(screen.getByRole('button', { name: 'Search pages' }));
      const search = await screen.findByRole('combobox', { name: '搜索页面' });
      const queryReplaced = waitForQueryNavigation(appRouter);
      await act(async () => {
        fireEvent.change(search, { target: { value: 'architecture' } });
      });
      await queryReplaced;
      const result = await screen.findByRole('option', { name: /Architecture notes/ });
      expect(screen.getByRole('textbox', { name: 'Document editor' })).toBe(editor);
      expect(editor.querySelector(`[data-blockid="${targetBlockId}"]`)).toBe(target);
      expect(target).not.toHaveClass('block-target-flash');
      scrollTo.mockClear();
      await act(async () => { fireEvent.click(result); });
    } else {
      await user.click(screen.getByRole('tab', { name: 'Show backlinks' }));
      scrollTo.mockClear();
      const backlink = await screen.findByRole('button', { name: 'Architecture backlink' });
      await act(async () => { fireEvent.click(backlink); });
    }
  };

  await openTarget();
  await waitFor(() => expect(target).toHaveClass('block-target-flash'));
  expect(scrollTarget).toHaveBeenCalledExactlyOnceWith({ block: 'center' });
  expect.soft(scrollTo).not.toHaveBeenCalled();
  fireEvent.animationEnd(target);
  expect(target).not.toHaveClass('block-target-flash');

  await openTarget();
  await waitFor(() => expect(scrollTarget).toHaveBeenCalledTimes(2));
  expect(scrollTarget).toHaveBeenLastCalledWith({ block: 'center' });
  expect(target).toHaveClass('block-target-flash');
  expect(screen.getByRole('textbox', { name: 'Document editor' })).toBe(editor);
  expect(scrollTo).not.toHaveBeenCalled();
});
