import { confirmAction } from '../../../src/ui/confirm-action';

vi.mock('../../../src/ui/confirm-action', () => ({ confirmAction: vi.fn(async () => false) }));

import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserHistory, createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { createAppRouter } from '../../../src/app/app';
import type { AssetApi } from '../../../src/features/assets/asset-api';
import { createAuthSession } from '../../../src/features/auth/auth-session';
import { createPage } from '../../../src/features/documents/creation/use-create-page';
import type {
  DocumentVersionApi,
  DocumentVersionMetadata,
} from '../../../src/features/documents/history/use-document-versions';
import { backlinksQueryKey } from '../../../src/features/documents/references/use-backlinks';
import type { DocumentApi } from '../../../src/features/documents/use-document';
import { documentSearchQueryKey } from '../../../src/features/search/use-document-search';
import { documentTreeQueryKey } from '../../../src/features/workspace/tree/use-document-tree';
import { matchMediaStub } from '../../support/match-media';

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: matchMediaStub(query => query === '(min-width: 768px)' || query === '(min-width: 1180px)'),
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
  return new Promise<void>(resolve => {
    const unsubscribe = router.subscribe('onRendered', event => {
      if (event.hrefChanged && !event.pathChanged) {
        unsubscribe();
        resolve();
      }
    });
  });
}

function useNativeWindowPopStateOrdering() {
  // Native Window traversal invokes listeners in registration order and drains
  // microtasks between them. jsdom instead prioritizes capture listeners.
  const listeners = new Set<EventListenerOrEventListenerObject>();
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  const dispatch = (event: PopStateEvent) => {
    let stopped = false;
    Object.defineProperty(event, 'stopImmediatePropagation', {
      value: () => {
        stopped = true;
      },
    });
    void (async () => {
      for (const listener of [...listeners]) {
        if (stopped) break;
        if (!listeners.has(listener)) continue;
        if (typeof listener === 'function') listener.call(window, event);
        else listener.handleEvent(event);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    })();
  };
  add('popstate', dispatch);
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    if (type === 'popstate') listeners.add(listener);
    else add(type, listener, options);
  });
  vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
    if (type === 'popstate') listeners.delete(listener);
    else remove(type, listener, options);
  });
  return () => {
    listeners.clear();
    remove('popstate', dispatch);
  };
}

function navigationDocument(id: string, title: string) {
  return {
    id,
    workspaceId: 'workspace-1',
    title,
    content: createEmptyDocument(`${id}-block`),
    contentSchemaVersion: 10 as const,
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
}

it('keeps traversal registration local to each router and releases guards on cleanup and history disposal', () => {
  const first = createAppRouter({ history: createMemoryHistory() });
  const second = createAppRouter({ history: createMemoryHistory() });
  const departures: string[] = [];
  const unregisterFirst = first.options.context.registerHistoryGuard(() => departures.push('first'));
  const unregisterSecond = second.options.context.registerHistoryGuard(() => departures.push('second'));
  try {
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    expect(departures).toEqual(['first', 'second']);
    first.history.destroy();
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    expect(departures).toEqual(['first', 'second', 'second']);
    unregisterFirst();
    unregisterSecond();
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    expect(departures).toEqual(['first', 'second', 'second']);
  } finally {
    first.history.destroy();
    second.history.destroy();
  }
});

function seedNavigationDocuments(queryClient: QueryClient) {
  const first = navigationDocument('history-a', 'History A');
  const second = navigationDocument('history-b', 'History B');
  queryClient.setQueryData(['document', first.id], first);
  queryClient.setQueryData(['document', second.id], second);
  queryClient.setQueryData(backlinksQueryKey(first.id), []);
  queryClient.setQueryData(backlinksQueryKey(second.id), []);
  queryClient.setQueryData(
    documentTreeQueryKey,
    [first, second].map((document, index) => ({
      id: document.id,
      workspaceId: document.workspaceId,
      title: document.title,
      parentId: null,
      sortOrder: String(index),
      revision: document.revision,
    })),
  );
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

function recordingVersionApi() {
  const checkpoints: Array<{ documentId: string; baseRevision: number }> = [];
  const metadata = (documentId: string): DocumentVersionMetadata => ({
    id: `version-${documentId}`,
    documentId,
    revision: 1,
    contentSchemaVersion: 1,
    title: `Version ${documentId}`,
    actorId: 'user-1',
    source: 'web',
    reason: 'initial',
    summary: `Version ${documentId}`,
    createdAt: '2026-09-05T00:00:00.000Z',
  });
  const api: DocumentVersionApi = {
    list: async () => ({ items: [], nextCursor: null }),
    get: async documentId => ({ ...metadata(documentId), content: createEmptyDocument(`${documentId}-version`) }),
    checkpoint: async (documentId, baseRevision) => {
      checkpoints.push({ documentId, baseRevision });
      return metadata(documentId);
    },
    restore: async () => {
      throw new Error('Restore is outside this navigation fixture.');
    },
  };
  return { api, checkpoints };
}

function mutableNavigationApi() {
  const documents = new Map([
    ['history-a', navigationDocument('history-a', 'History A')],
    ['history-b', navigationDocument('history-b', 'History B')],
  ]);
  const updates: Array<{ documentId: string; baseRevision: number; title?: string }> = [];
  const api: DocumentApi = {
    async getDocument(documentId) {
      const document = documents.get(documentId);
      if (document === undefined) throw new Error(`Missing ${documentId}`);
      return document;
    },
    async updateDocument(update) {
      const current = documents.get(update.documentId);
      if (current === undefined || current.revision !== update.baseRevision) throw new Error('Stale test revision');
      updates.push({
        documentId: update.documentId,
        baseRevision: update.baseRevision,
        ...(update.title === undefined ? {} : { title: update.title }),
      });
      const saved = {
        ...current,
        content: update.content,
        title: update.title ?? current.title,
        revision: current.revision + 1,
      };
      documents.set(update.documentId, saved);
      return { revision: saved.revision };
    },
    async createDocument(input) {
      const document = navigationDocument(crypto.randomUUID(), input.title);
      const created = { ...document, content: input.content };
      documents.set(created.id, created);
      return created;
    },
    async listDocumentTree() {
      return [...documents.values()].map((document, index) => ({
        id: document.id,
        workspaceId: document.workspaceId,
        title: document.title,
        parentId: null,
        sortOrder: String(index),
        revision: document.revision,
      }));
    },
    async listBacklinks() {
      return [];
    },
    async moveDocument(input) {
      const current = documents.get(input.documentId)!;
      return [...documents.values()].map(document => ({
        id: document.id,
        title: document.title,
        parentId: document.id === current.id ? input.targetParentId : null,
        sortOrder: document.id,
      }));
    },
  };
  return { api, documents, updates };
}

async function enterEditMode() {
  await waitFor(
    () => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
    { timeout: 5000 },
  );
}

async function startPendingImage() {
  await screen.findByRole('textbox', { name: '正文编辑器' });
  await waitFor(
    () => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
    { timeout: 5000 },
  );
  const picker = document.querySelector<HTMLInputElement>('input[data-asset-kind="image"]');
  expect(picker).not.toBeNull();
  await userEvent.upload(picker!, new File(['png'], 'pending.png', { type: 'image/png' }));
  expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
}

it('keeps an uploading document open when logout is declined and checkpoints before an accepted logout', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const uploads = deferredAssetApi();
  const versions = recordingVersionApi();
  const documents = mutableNavigationApi();
  const storage = new Map<string, string>();
  const session = createAuthSession({
    storage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
      removeItem: key => {
        storage.delete(key);
      },
    },
    now: Date.now,
    apiOrigin: 'https://kb.test',
    lock: async run => run(),
    fetch: async input => {
      if ((input instanceof Request ? input.url : String(input)).endsWith('/logout')) {
        expect(versions.checkpoints).toEqual([{ documentId: 'history-a', baseRevision: 1 }]);
        return Response.json({ code: 'success', desc: '成功', data: null });
      }
      return Response.json({
        code: 'success',
        desc: '成功',
        data: {
          tokenType: 'Bearer',
          token: 'opaque',
          expiresAt: '2099-01-01T00:00:00Z',
          user: { id: 'owner-1', username: 'alice' },
        },
      });
    },
  });
  await session.signIn('owner@example.test', 'password');
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/history-a'] }),
    sessionAuth: session,
    assetApi: uploads.api,
    versionApi: versions.api,
    documentApi: documents.api,
  });
  const confirm = vi.mocked(confirmAction).mockResolvedValue(false);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  await enterEditMode();
  await startPendingImage();
  await userEvent.click(screen.getByRole('button', { name: '账户与设置' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '退出登录' }));
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBeVisible();
  expect(uploads.signals[0]?.aborted).toBe(false);
  expect(await session.hasSession()).toBe(true);
  confirm.mockResolvedValue(true);
  await userEvent.click(screen.getByRole('button', { name: '账户与设置' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '退出登录' }));
  expect(await screen.findByRole('button', { name: '登录' })).toBeVisible();
  expect(await session.hasSession()).toBe(false);
  expect(uploads.signals[0]?.aborted).toBe(true);
  expect(queryClient.getQueryData(['document', 'history-a'])).toBeUndefined();
});

it('blocks browser back and forward while an upload owns file bytes, then disposes accepted uploads', async context => {
  context.onTestFinished(useNativeWindowPopStateOrdering());
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  window.history.replaceState(null, '', '/documents/history-a');
  const uploads = deferredAssetApi();
  const versions = recordingVersionApi();
  const appRouter = createAppRouter({
    history: () => {
      const history = createBrowserHistory();
      history.push('/documents/history-b');
      history.flush();
      return history;
    },
    assetApi: uploads.api,
    versionApi: versions.api,
    sessionAuth: { hasSession: async () => true },
  });
  const history = appRouter.history;
  browserHistoryForCleanup = history;
  const confirm = vi.mocked(confirmAction);
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('History B');
  await enterEditMode();
  await startPendingImage();
  expect(uploads.signals[0]?.aborted).toBe(false);

  confirm.mockResolvedValueOnce(false);
  history.back();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-b'));
  expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
  expect(uploads.signals[0]?.aborted).toBe(false);
  expect(versions.checkpoints).toEqual([]);

  confirm.mockResolvedValueOnce(true);
  history.back();
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
  expect(uploads.signals[0]?.aborted).toBe(true);
  expect(versions.checkpoints).toEqual([{ documentId: 'history-b', baseRevision: 1 }]);

  await enterEditMode();
  await startPendingImage();
  expect(uploads.signals[1]?.aborted).toBe(false);
  expect(versions.checkpoints).toHaveLength(1);
  confirm.mockResolvedValueOnce(false);
  history.forward();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
  expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
  expect(uploads.signals[1]?.aborted).toBe(false);

  confirm.mockResolvedValueOnce(true);
  history.forward();
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-b'));
  expect(uploads.signals[1]?.aborted).toBe(true);
  expect(confirm).toHaveBeenCalledTimes(4);
  expect(versions.checkpoints).toEqual([
    { documentId: 'history-b', baseRevision: 1 },
    { documentId: 'history-a', baseRevision: 1 },
  ]);

  rendered.unmount();
});

it('prompts once for an explicit page switch with an unfinished upload', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const history = createMemoryHistory({ initialEntries: ['/documents/history-b'] });
  const uploads = deferredAssetApi();
  const versions = recordingVersionApi();
  const appRouter = createAppRouter({
    history,
    assetApi: uploads.api,
    versionApi: versions.api,
    sessionAuth: { hasSession: async () => true },
  });
  const confirm = vi.mocked(confirmAction).mockResolvedValue(true);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('History B');
  await enterEditMode();
  await startPendingImage();

  await userEvent.click(screen.getByRole('button', { name: 'History A' }));

  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
  expect(confirm).toHaveBeenCalledExactlyOnceWith('文件尚未完成上传，离开此页面将取消上传。确定要离开吗？', {
    title: '文件还在上传',
    cancelLabel: '继续等待',
    confirmLabel: '仍然离开',
  });
  expect(uploads.signals[0]?.aborted).toBe(true);
  expect(versions.checkpoints).toEqual([{ documentId: 'history-b', baseRevision: 1 }]);
});

it('opens a cached page without waiting for its saved predecessor checkpoint', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const versions = recordingVersionApi();
  const originalCheckpoint = versions.api.checkpoint;
  let finishCheckpoint!: () => void;
  const checkpointGate = new Promise<void>(resolve => {
    finishCheckpoint = resolve;
  });
  versions.api.checkpoint = async (...input) => {
    const result = await originalCheckpoint(...input);
    await checkpointGate;
    return result;
  };
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/history-b'] }),
    versionApi: versions.api,
    sessionAuth: { hasSession: async () => true },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  try {
    expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('History B');
    await userEvent.click(screen.getByRole('button', { name: 'History A' }));

    await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
    expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('History A');
    expect(versions.checkpoints).toEqual([{ documentId: 'history-b', baseRevision: 1 }]);
  } finally {
    finishCheckpoint();
  }
});

it('checkpoints saved changes before browser Back and Forward without rolling the live revision backward', async context => {
  context.onTestFinished(useNativeWindowPopStateOrdering());
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  window.history.replaceState(null, '', '/documents/history-a');
  const documents = mutableNavigationApi();
  const versions = recordingVersionApi();
  const appRouter = createAppRouter({
    history: createBrowserHistory,
    documentApi: documents.api,
    versionApi: versions.api,
    sessionAuth: { hasSession: async () => true },
  });
  const history = appRouter.history;
  browserHistoryForCleanup = history;
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );

  await enterEditMode();
  await act(async () => {
    await appRouter.navigate({ to: '/documents/$documentId', params: { documentId: 'history-b' } });
  });
  await enterEditMode();
  const title = await screen.findByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(title).toHaveValue('History B'));
  fireEvent.change(title, { target: { value: 'History B saved before Back' } });
  await waitFor(() => expect(documents.documents.get('history-b')?.revision).toBe(2));

  history.back();
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-a'));
  expect(versions.checkpoints).toEqual([{ documentId: 'history-b', baseRevision: 2 }]);

  await enterEditMode();
  fireEvent.change(await screen.findByRole('textbox', { name: '页面标题' }), {
    target: { value: 'History A saved before Forward' },
  });
  await waitFor(() => expect(documents.documents.get('history-a')?.revision).toBe(2));

  history.forward();
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-b'));
  expect(versions.checkpoints).toEqual([
    { documentId: 'history-b', baseRevision: 2 },
    { documentId: 'history-a', baseRevision: 2 },
  ]);
  await enterEditMode();
  expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('History B saved before Back');

  fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), {
    target: { value: 'History B saved after Forward' },
  });
  await waitFor(() => expect(documents.documents.get('history-b')?.revision).toBe(3));
  expect(documents.updates.map(({ documentId, baseRevision }) => ({ documentId, baseRevision }))).toEqual([
    { documentId: 'history-b', baseRevision: 1 },
    { documentId: 'history-a', baseRevision: 1 },
    { documentId: 'history-b', baseRevision: 2 },
  ]);
});

it('mounts the interactive document editor in the workspace writing slot', async () => {
  const user = userEvent.setup();
  const document = {
    id: 'doc-test',
    workspaceId: 'workspace-1',
    title: 'Loaded from API',
    content: createEmptyDocument('block-test'),
    contentSchemaVersion: 10 as const,
    revision: 3,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const api: DocumentApi = {
    getDocument: async () => document,
    updateDocument: async ({ baseRevision }) => ({ revision: baseRevision + 1 }),
    createDocument: async ({ title, content }) => ({ ...document, id: 'copy-test', title, content, revision: 1 }),
    listDocumentTree: async () => [
      {
        id: document.id,
        workspaceId: document.workspaceId,
        title: document.title,
        parentId: null,
        sortOrder: 'a',
        revision: document.revision,
      },
    ],
    listBacklinks: async () => [],
    moveDocument: async input => [
      {
        ...document,
        id: input.documentId,
        workspaceId: document.workspaceId,
        title: document.title,
        parentId: input.targetParentId,
        sortOrder: 'a',
        revision: document.revision,
      },
    ],
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/doc-test'] }),
    sessionAuth: { hasSession: async () => true },
    documentApi: api,
  });
  try {
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={appRouter} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Loaded from API'));
    const editor = await screen.findByRole('textbox', { name: '正文编辑器' });
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
    );
    await user.click(editor);
    await user.keyboard('/');

    expect(screen.getByRole('listbox', { name: '插入块' })).toBeVisible();
  } finally {
    appRouter.history.destroy();
  }
});

it('opens the created page without waiting for the document tree refresh', async () => {
  const document = {
    id: 'created-page',
    workspaceId: 'workspace-1',
    title: '未命名页面',
    content: createEmptyDocument('created-block'),
    contentSchemaVersion: 10 as const,
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const createDocument = vi.fn(async () => document);
  const api = {
    createDocument,
  } as Pick<DocumentApi, 'createDocument'>;
  const queryClient = new QueryClient();
  queryClient.setQueryData(documentTreeQueryKey, []);
  const events: string[] = [];
  let finishTreeRefresh: (() => void) | undefined;
  const treeRefresh = new Promise<void>(resolve => {
    finishTreeRefresh = resolve;
  });
  vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async () => {
    events.push('refresh');
    await treeRefresh;
  });
  const navigate = vi.fn(async (documentId: string) => {
    events.push('navigate');
    expect(queryClient.getQueryData(['document', documentId])).toEqual(document);
  });

  const creation = createPage({
    api,
    queryClient,
    parentId: 'parent-page',
    navigate,
  });

  await waitFor(() => expect(queryClient.getQueryData(['document', document.id])).toEqual(document));
  try {
    expect(createDocument).toHaveBeenCalledTimes(1);
    expect(createDocument).toHaveBeenCalledWith({
      title: '未命名页面',
      content: expect.objectContaining({ type: 'doc' }),
      parentId: 'parent-page',
      operationId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u),
    });
    expect(events).toEqual(['navigate', 'refresh']);
    await expect(creation).resolves.toBeUndefined();
    expect(navigate).toHaveBeenCalledWith('created-page');
  } finally {
    finishTreeRefresh?.();
    await creation;
  }
});

it('navigates from the root workspace when a server page is clicked', async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(documentTreeQueryKey, [
    {
      id: 'server-page',
      workspaceId: 'workspace-1',
      title: 'Server page',
      parentId: null,
      sortOrder: 'a',
      revision: 1,
    },
  ]);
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

interface QueryMirrorCase {
  readonly name: string;
  readonly initialEntry: string;
  readonly seed: (queryClient: QueryClient) => void;
  readonly retyped: string;
  readonly expectedSearchAfterRetype: Record<string, string>;
  readonly expectedNavigateAfterRetype: Record<string, unknown>;
  readonly expectedSearchAfterClose: Record<string, string>;
  readonly expectedNavigateAfterClose: Record<string, unknown>;
  readonly afterRender?: () => void;
  readonly afterFirstReplacement?: (router: { history: { length: number } }) => void;
}

it.each<QueryMirrorCase>([
  {
    name: 'a direct root query',
    initialEntry: '/?q=架构',
    seed: queryClient => {
      queryClient.setQueryData(documentSearchQueryKey('架构', null), { items: [], nextCursor: null });
      queryClient.setQueryData(documentSearchQueryKey('知识组织', null), { items: [], nextCursor: null });
    },
    retyped: '知识组织',
    expectedSearchAfterRetype: { q: '知识组织' },
    expectedNavigateAfterRetype: {
      to: '/',
      search: { q: '知识组织' },
      replace: true,
      resetScroll: false,
    },
    expectedSearchAfterClose: {},
    expectedNavigateAfterClose: { to: '/', search: {}, replace: true, resetScroll: false },
    afterRender: () => {
      expect(screen.getByRole('dialog', { name: '命令面板' })).toBeVisible();
    },
    afterFirstReplacement: router => {
      expect(router.history.length).toBe(1);
    },
  },
  {
    name: 'a direct document query that preserves its block',
    initialEntry: '/documents/document-with-query?block=source-block&q=架构',
    seed: queryClient => {
      const documentId = 'document-with-query';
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
    },
    retyped: '认证',
    expectedSearchAfterRetype: { block: 'source-block', q: '认证' },
    expectedNavigateAfterRetype: {
      to: '/documents/$documentId',
      params: { documentId: 'document-with-query' },
      search: { block: 'source-block', q: '认证' },
      replace: true,
      resetScroll: false,
    },
    expectedSearchAfterClose: { block: 'source-block' },
    expectedNavigateAfterClose: {
      to: '/documents/$documentId',
      params: { documentId: 'document-with-query' },
      search: { block: 'source-block' },
      replace: true,
      resetScroll: false,
    },
  },
])(
  'opens $name after auth and mirrors input with history replacement',
  async ({
    initialEntry,
    seed,
    retyped,
    expectedSearchAfterRetype,
    expectedNavigateAfterRetype,
    expectedSearchAfterClose,
    expectedNavigateAfterClose,
    afterRender,
    afterFirstReplacement,
  }) => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    });
    seed(queryClient);
    const history = createMemoryHistory({ initialEntries: [initialEntry] });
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

    const search = await screen.findByRole('combobox', { name: '搜索页面、卡片或命令' });
    expect(search).toHaveValue('架构');
    afterRender?.();

    navigate.mockClear();
    scrollTo.mockClear();

    const retypedNavigation = waitForQueryNavigation(appRouter);
    fireEvent.change(search, { target: { value: retyped } });
    await retypedNavigation;
    expect(appRouter.state.location.search).toEqual(expectedSearchAfterRetype);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining(expectedNavigateAfterRetype));
    afterFirstReplacement?.(appRouter);
    expect(actions.at(-1)).toBe('REPLACE');

    navigate.mockClear();
    scrollTo.mockClear();
    const closed = waitForQueryNavigation(appRouter);
    await user.keyboard('{Escape}');
    await closed;
    expect(appRouter.state.location.search).toEqual(expectedSearchAfterClose);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining(expectedNavigateAfterClose));
  },
);

interface ClearsQCase {
  readonly name: string;
  readonly query: string;
  readonly searchResult: {
    type: 'document';
    documentId: string;
    title: string;
    snippet: string;
    sourceBlockId: string | null;
    matchedBy: 'body' | 'title';
    score: number;
    updatedAt: string;
  };
  readonly documentBlockId: string;
  readonly expectedSearch: Record<string, string>;
}

it.each<ClearsQCase>([
  {
    name: 'a search result block',
    query: 'architecture',
    searchResult: {
      type: 'document',
      documentId: 'target-document',
      title: 'Architecture notes',
      snippet: 'Architecture context',
      sourceBlockId: 'architecture-block',
      matchedBy: 'body',
      score: 8,
      updatedAt: '2026-09-05T00:00:00.000Z',
    },
    documentBlockId: 'architecture-block',
    expectedSearch: { block: 'architecture-block' },
  },
  {
    name: 'a document-level search result',
    query: 'workspace',
    searchResult: {
      type: 'document',
      documentId: 'document-level-result',
      title: 'Workspace overview',
      snippet: 'Workspace context',
      sourceBlockId: null,
      matchedBy: 'title',
      score: 10,
      updatedAt: '2026-09-05T00:00:00.000Z',
    },
    documentBlockId: 'overview-block',
    expectedSearch: {},
  },
])(
  'clears q and carries $name into document navigation',
  async ({ query, searchResult, documentBlockId, expectedSearch }) => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    });
    queryClient.setQueryData(documentSearchQueryKey(query, null, { scope: 'all' }), {
      items: [searchResult],
      nextCursor: null,
    });
    queryClient.setQueryData(['document', searchResult.documentId], {
      id: searchResult.documentId,
      workspaceId: 'workspace-1',
      title: searchResult.title,
      content: createEmptyDocument(documentBlockId),
      revision: 1,
      updatedAt: searchResult.updatedAt,
    });
    queryClient.setQueryData(documentTreeQueryKey, []);
    const history = createMemoryHistory({ initialEntries: [`/?q=${query}`] });
    const appRouter = createAppRouter({
      history,
      sessionAuth: { hasSession: async () => true },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={appRouter} />
      </QueryClientProvider>,
    );

    const search = await screen.findByRole('combobox', { name: '搜索页面、卡片或命令' });
    expect(await screen.findByRole('option', { name: new RegExp(searchResult.title) })).toBeVisible();
    await user.click(search);
    await user.keyboard('{ArrowDown}{Enter}');

    await waitFor(() => expect(appRouter.state.location.pathname).toBe(`/documents/${searchResult.documentId}`));
    expect(appRouter.state.location.search).toEqual(expectedSearch);
  },
);

it.each(['search result', 'backlink'] as const)(
  'recenters and flashes the same block for each explicit %s navigation without resetting to the top',
  async entryPoint => {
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
    queryClient.setQueryData(backlinksQueryKey(documentId), [
      {
        sourceDocumentId: documentId,
        sourceTitle: 'Architecture backlink',
        sourceBlockId: targetBlockId,
        targetBlockId: 'long-block-0',
      },
    ]);
    queryClient.setQueryData(documentSearchQueryKey('architecture', null, { scope: 'all' }), {
      items: [
        {
          type: 'document',
          documentId,
          title: 'Architecture notes',
          snippet: 'Architecture context',
          sourceBlockId: targetBlockId,
          matchedBy: 'body',
          score: 8,
          updatedAt: '2026-09-05T00:00:00.000Z',
        },
      ],
      nextCursor: null,
    });
    const history = createMemoryHistory({ initialEntries: [`/documents/${documentId}`] });
    const appRouter = createAppRouter({ history, sessionAuth: { hasSession: async () => true } });
    const scrollTo = vi.spyOn(window, 'scrollTo');
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={appRouter} />
      </QueryClientProvider>,
    );
    const editor = await screen.findByRole('textbox', { name: '正文编辑器' });
    const target = editor.querySelector<HTMLElement>(`[data-blockid="${targetBlockId}"]`)!;
    const scrollTarget = vi.spyOn(target, 'scrollIntoView');
    scrollTarget.mockClear();

    const openTarget = async () => {
      if (entryPoint === 'search result') {
        await user.click(screen.getByRole('button', { name: '搜索或执行命令' }));
        const search = await screen.findByRole('combobox', { name: '搜索页面、卡片或命令' });
        const queryReplaced = waitForQueryNavigation(appRouter);
        await act(async () => {
          fireEvent.change(search, { target: { value: 'architecture' } });
        });
        await queryReplaced;
        const result = await screen.findByRole('option', { name: /Architecture notes/ });
        expect(screen.getByRole('textbox', { name: '正文编辑器', hidden: true })).toBe(editor);
        expect(editor.querySelector(`[data-blockid="${targetBlockId}"]`)).toBe(target);
        expect(target).not.toHaveClass('block-target-flash');
        scrollTo.mockClear();
        await act(async () => {
          fireEvent.click(result);
        });
      } else {
        const reveal = screen.queryByRole('button', { name: '展开页面详情' });
        if (reveal) await user.click(reveal);
        await user.click(await screen.findByRole('tab', { name: '反向链接' }));
        scrollTo.mockClear();
        await screen.findByRole('button', { name: 'Architecture backlink' });
        const backlink = await screen.findByRole('button', { name: '定位引用 1' });
        await act(async () => {
          fireEvent.click(backlink);
        });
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
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBe(editor);
    expect(scrollTo).not.toHaveBeenCalled();
  },
);

it('opens existing documents ready to edit without mode controls', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/history-a'] }),
    sessionAuth: { hasSession: async () => true },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  const editor = await screen.findByRole('textbox', { name: '正文编辑器' });
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('History A');
  expect(screen.queryByRole('radio', { name: /^(浏览|编辑)$/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '更多页面操作' }));
  expect(screen.queryByRole('button', { name: '编辑页面' })).not.toBeInTheDocument();
  expect(editor).not.toHaveFocus();
});

it('keeps subsequent documents editable', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/history-a'] }),
    sessionAuth: { hasSession: async () => true },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
  );

  await userEvent.click(await screen.findByRole('button', { name: 'History B' }));
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-b'));
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
  );
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('History B');
});

it('creates an editable page without an edit-mode query', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const documents = mutableNavigationApi();
  const appRouter = createAppRouter({
    history: createMemoryHistory(),
    documentApi: documents.api,
    sessionAuth: { hasSession: async () => true },
  });
  const locations: string[] = [];
  const unsubscribe = appRouter.history.subscribe(({ location }) => locations.push(location.href));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  await userEvent.click(
    within(await screen.findByRole('region', { name: '页面' })).getByRole('button', { name: '新建页面' }),
  );
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
  );
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('');
  await waitFor(() => expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveFocus());
  expect(locations.some(href => href.includes('mode=edit'))).toBe(false);
  unsubscribe();
});

import { captureApiMock } from '../features/captures/capture-fixture';

it('opens the capture inbox with URL filters and marks its workspace navigation active', async () => {
  const api = captureApiMock();
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/captures?kind=link&q=设计'] }),
    sessionAuth: { hasSession: async () => true },
    documentApi: mutableNavigationApi().api,
    captureApi: api,
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('textbox', { name: '搜索收藏' }, { timeout: 5000 })).toBeVisible();
  expect(screen.getByRole('button', { name: /^全部收藏/ })).toHaveAttribute('aria-current', 'page');
  await userEvent.click(screen.getByRole('button', { name: /^已归档/ }));
  await waitFor(() => expect(appRouter.state.location.search).toMatchObject({ view: 'archived' }));
  expect(screen.getByRole('textbox', { name: '搜索收藏' })).toHaveValue('设计');
  await waitFor(() =>
    expect(api.list).toHaveBeenCalledWith(
      expect.objectContaining({ view: 'all', kind: 'link', q: '设计' }),
      expect.any(AbortSignal),
    ),
  );
  appRouter.history.destroy();
});

it.each(['/captures', '/captures/capture-1'])('requires authentication for %s', async path => {
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    sessionAuth: { hasSession: async () => false },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: '登录' });
  expect(appRouter.state.location.pathname).toBe('/login');
  expect(appRouter.state.location.search).toMatchObject({ redirect: path });
  appRouter.history.destroy();
});

it('keeps pending document uploads protected when navigating to the capture inbox', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  seedNavigationDocuments(queryClient);
  const uploads = deferredAssetApi();
  const versions = recordingVersionApi();
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/history-a'] }),
    sessionAuth: { hasSession: async () => true },
    assetApi: uploads.api,
    versionApi: versions.api,
    documentApi: mutableNavigationApi().api,
    captureApi: captureApiMock(),
  });
  const confirm = vi.mocked(confirmAction).mockResolvedValue(false);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  await enterEditMode();
  await startPendingImage();
  await userEvent.click(screen.getByRole('link', { name: '收集箱' }));
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  expect(appRouter.state.location.pathname).toBe('/documents/history-a');
  expect(uploads.signals[0]?.aborted).toBe(false);
  confirm.mockResolvedValue(true);
  await userEvent.click(screen.getByRole('link', { name: '收集箱' }));
  await screen.findByRole('textbox', { name: '搜索收藏' });
  expect(uploads.signals[0]?.aborted).toBe(true);
  expect(versions.checkpoints).toEqual([{ documentId: 'history-a', baseRevision: 1 }]);
  appRouter.history.destroy();
});
