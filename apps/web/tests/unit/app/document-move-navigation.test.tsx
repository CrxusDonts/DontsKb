import { createBackendClient } from '@dontskb/api-client';
import type { EditorDocument } from '@dontskb/editor';
import { CancelledError, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAppRouter } from '../../../src/app/app';
import { DraftStore } from '../../../src/features/documents/editing/draft-store';
import { createDocumentApi, type DocumentSnapshot } from '../../../src/features/documents/use-document';
import { documentTreeQueryKey } from '../../../src/features/workspace/tree/use-document-tree';
import { deferred } from '../../support/deferred';

let apiClient: ReturnType<typeof createBackendClient>;
// Inject only the HTTP transport. The generated client, Router, editor,
// SaveController, query caches and IndexedDB DraftStore all run unchanged.
vi.mock('../../../src/app/providers', () => ({ useBackendClient: () => apiClient }));

function body(blockId: string, text: string): EditorDocument {
  return { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId }, content: [{ type: 'text', text }] }] };
}

const releases: Array<() => void> = [];

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: () => undefined });
  Object.defineProperty(globalThis, 'CSS', { configurable: true, value: { escape: (value: string) => value } });
});

afterEach(() => {
  for (const release of releases.splice(0)) release();
  cleanup();
  vi.restoreAllMocks();
});

function fixture({
  cachedB = true,
  remoteRevision = 1,
  holdResponse = false,
  holdFirstBGet = false,
}: {
  cachedB?: boolean;
  remoteRevision?: number;
  holdResponse?: boolean;
  holdFirstBGet?: boolean;
} = {}) {
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  const blockB = `block-${b}`;
  const makeDocument = (id: string, title: string, text: string, revision: number, sortOrder: string) => ({
    id,
    ownerId: 'test-owner',
    title,
    content: body(`block-${id}`, text),
    revision,
    updatedAt: `2026-09-05T00:0${revision}:00.000Z`,
    createdAt: '2026-09-05T00:00:00.000Z',
    contentSchemaVersion: 1,
    status: 'active',
    parentId: null as string | null,
    sortOrder,
  });
  const originalB = makeDocument(b, 'Page B', 'Body B v1', 1, 'a1');
  const documents = new Map<string, ReturnType<typeof makeDocument>>([
    [a, makeDocument(a, 'Page A', 'Body A', 1, 'a0')],
    [b, { ...originalB, revision: remoteRevision, content: body(blockB, `Body B v${remoteRevision}`) }],
  ]);
  const moveStarted = deferred<void>();
  const releaseMove = deferred<void>();
  const moveCommitted = deferred<void>();
  const releaseResponse = deferred<void>();
  const getStarted = deferred<void>();
  const releaseGet = deferred<void>();
  releases.push(releaseMove.resolve, releaseResponse.resolve, releaseGet.resolve);
  const gets: string[] = [];
  const patches: Array<{ id: string; baseRevision: number; title?: string; content: EditorDocument }> = [];
  let failMove = false;
  const json = (value: unknown, status = 200) =>
    new Response(
      JSON.stringify(
        status >= 400
          ? { code: 'failure', desc: 'Request failed', data: null }
          : { code: 'success', desc: '成功', data: value },
      ),
      {
        status,
        headers: { 'content-type': 'application/json' },
      },
    );
  const transport: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const path = new URL(request.url).pathname;
    if (path === '/api/v1/navigation') return json({ favorites: [], recent: [] });
    if (path === '/api/v1/auth/me') return json({ id: 'test-owner', username: 'alice' });
    if (path.endsWith('/visit') && request.method === 'POST') return json(null);
    if (path === '/api/v1/tags') return json([]);
    if (path === '/api/v1/document-tree' && request.method === 'GET')
      return json(
        [...documents.values()].map((document, position) => ({
          id: document.id,
          title: document.title,
          parentId: document.parentId,
          position,
        })),
      );
    if (path === '/api/v1/search')
      return json({
        items: [
          {
            type: 'document',
            documentId: b,
            title: 'Page B',
            snippet: 'Body B',
            sourceBlockId: blockB,
            matchedBy: 'body',
            score: 8,
            updatedAt: documents.get(b)!.updatedAt,
          },
        ],
        nextCursor: null,
      });
    if (path.endsWith('/backlinks'))
      return json(
        path.includes(a)
          ? [
              {
                sourceDocumentId: b,
                sourceTitle: 'Backlink to B',
                sourceBlockId: blockB,
                targetBlockId: null,
              },
            ]
          : [],
      );
    const id = path.includes('/document-tree/') ? path.split('/')[4]! : path.split('/')[4]!;
    const current = documents.get(id);
    if (current === undefined) throw new Error(`Unexpected HTTP request ${request.method} ${path}`);
    if (path.endsWith('/versions')) {
      if (request.method === 'GET') return json({ items: [], nextCursor: null });
      return json({
        id: crypto.randomUUID(),
        documentId: id,
        revision: current.revision,
        contentSchemaVersion: 1,
        title: current.title,
        actorId: 'test-owner',
        source: 'web',
        reason: 'checkpoint',
        summary: current.title,
        createdAt: current.updatedAt,
      });
    }
    if (path.endsWith('/position')) {
      const move = (await request.json()) as { position: number; parentId: string | null };
      moveStarted.resolve();
      await releaseMove.promise;
      if (failMove) return json({ detail: 'Move unavailable' }, 503);
      const latest = documents.get(id)!;
      const moved = { ...latest, revision: latest.revision, parentId: move.parentId, sortOrder: 'Zz' };
      documents.set(id, moved);
      moveCommitted.resolve();
      if (holdResponse) await releaseResponse.promise;
      return json(
        [...documents.values()].map((document, position) => ({
          id: document.id,
          title: document.title,
          parentId: document.parentId,
          position,
        })),
      );
    }
    if (request.method === 'PUT') {
      const update = (await request.json()) as {
        baseRevision: number;
        title: string;
        content: { schemaVersion: 4; editor: EditorDocument };
      };
      patches.push({ id, ...update, content: update.content.editor });
      if (update.baseRevision !== current.revision) return json({ detail: 'Revision conflict' }, 409);
      const updated = {
        ...current,
        content: update.content.editor,
        title: update.title ?? current.title,
        revision: current.revision + 1,
      };
      documents.set(id, updated);
      return json({ ...updated, content: { schemaVersion: 4, editor: updated.content } });
    }
    gets.push(id);
    if (id === b && holdFirstBGet) {
      holdFirstBGet = false;
      getStarted.resolve();
      await releaseGet.promise;
    }
    return json({ ...current, content: { schemaVersion: 4, editor: current.content } });
  };
  apiClient = createBackendClient('https://api.example.test', transport);
  const api = createDocumentApi(apiClient);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  if (cachedB) queryClient.setQueryData(['document', b], originalB);
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [`/documents/${a}`] }),
    sessionAuth: { hasSession: async () => true },
  });
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return {
    a,
    b,
    blockB,
    documents,
    queryClient,
    router,
    api,
    gets,
    patches,
    moveStarted,
    releaseMove,
    moveCommitted,
    releaseResponse,
    getStarted,
    releaseGet,
    failMove: () => {
      failMove = true;
    },
    drafts: new DraftStore(),
  };
}

async function enterEditMode() {
  // The first document initializes its editor and IndexedDB asynchronously on cold CI workers.
  await waitFor(
    () => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
    { timeout: 5_000 },
  );
}

async function moveB() {
  await enterEditMode();
  const handle = await screen.findByRole('treeitem', { name: 'Page B' });
  const rows = screen.getByRole('tree', { name: '工作区页面' }).querySelectorAll('li');
  rows.forEach((row, index) =>
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 32, 200, 32)),
  );
  handle.focus();
  fireEvent.keyDown(handle, { code: 'Space' });
  await waitFor(() => expect(handle).toHaveAttribute('data-dragging', 'true'));
  fireEvent.keyDown(handle, { code: 'ArrowUp' });
  fireEvent.keyDown(handle, { code: 'Space' });
}

async function renameAndFlush(f: ReturnType<typeof fixture>, title: string, destination: string) {
  await enterEditMode();
  fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: title } });
  await waitFor(() => expect(f.drafts.get(f.b)).resolves.toMatchObject({ title }));
  await userEvent.click(screen.getByRole('button', { name: destination }));
  await waitFor(() => expect(f.patches.some(patch => patch.id === f.b)).toBe(true));
}

async function waitForDocumentRoute(f: ReturnType<typeof fixture>, documentId: string) {
  await waitFor(() => expect(f.router.state.location.pathname).toBe(`/documents/${documentId}`), { timeout: 5_000 });
}

it('preserves the latest canonical body when moving a stale cached page and then saving only its title', async () => {
  const f = fixture({ remoteRevision: 2 });
  f.releaseMove.resolve();
  await moveB();
  // Revision 2 already existed before the move. Wait for the real move and its
  // mutation callbacks rather than accidentally matching that initial snapshot.
  await f.moveCommitted.promise;
  await waitFor(() => expect(f.queryClient.isMutating()).toBe(0));
  await waitFor(() => expect(f.documents.get(f.b)?.revision).toBe(2));
  await waitFor(() => expect(f.queryClient.getQueryData<DocumentSnapshot>(['document', f.b])?.revision).toBe(1));
  await userEvent.click(screen.getByRole('button', { name: 'Page B' }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Body B v2'));

  await renameAndFlush(f, 'Renamed B', 'Page A');

  expect(f.patches.find(patch => patch.id === f.b)).toMatchObject({
    baseRevision: 2,
    content: body(f.blockB, 'Body B v2'),
  });
  expect(f.documents.get(f.b)).toMatchObject({ revision: 3, title: 'Renamed B', content: body(f.blockB, 'Body B v2') });
  await expect(f.drafts.get(f.b)).resolves.toBeUndefined();
});

it.each([
  { entry: 'sidebar', cachedB: true, visitedB: false },
  { entry: 'sidebar', cachedB: false, visitedB: false },
  { entry: 'search', cachedB: true, visitedB: false },
  { entry: 'backlink', cachedB: true, visitedB: false },
  { entry: 'sidebar', cachedB: true, visitedB: true },
])(
  'gates $entry navigation to a moving non-current page (cached=$cachedB, revisited=$visitedB) while A stays editable',
  async ({ entry, cachedB, visitedB }) => {
    const f = fixture({ cachedB });
    if (visitedB) {
      await enterEditMode();
      await userEvent.click(screen.getByRole('button', { name: 'Page B' }));
      await waitFor(() => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Body B'));
      await userEvent.click(screen.getByRole('button', { name: 'Page A' }));
      await waitFor(() => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Body A'));
    }
    const readsBeforeMove = f.gets.filter(id => id === f.b).length;
    await moveB();
    await f.moveStarted.promise;
    const editorA = screen.getByRole('textbox', { name: '正文编辑器' });
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'A remains editable' } });
    await waitFor(() => expect(f.drafts.get(f.a)).resolves.toMatchObject({ title: 'A remains editable' }));
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBe(editorA);
    if (entry === 'search') {
      await userEvent.click(screen.getByRole('button', { name: '搜索或执行命令' }));
      const searchInput = await screen.findByRole('combobox', { name: '搜索页面、卡片或命令' });
      await userEvent.type(searchInput, 'Body');
      const results = await screen.findByRole('listbox', { name: '搜索结果' });
      await waitFor(() =>
        expect(within(results).getByRole('option', { name: /Page B/ })).toHaveAttribute('aria-disabled', 'false'),
      );
      // A slow typing/render cycle can expose results for a partial query first.
      await userEvent.type(searchInput, ' B');
      // Stale results intentionally stay visible but cannot navigate until current.
      await waitFor(() => expect(results).toHaveAttribute('aria-busy', 'false'));
      const target = within(results).getByRole('option', { name: /Page B/ });
      expect(target).toHaveAttribute('aria-disabled', 'false');
      await userEvent.click(target);
    } else if (entry === 'backlink') {
      const reveal = screen.queryByRole('button', { name: '展开页面详情' });
      if (reveal) await userEvent.click(reveal);
      await userEvent.click(await screen.findByRole('tab', { name: '反向链接' }));
      await userEvent.click(
        within(await screen.findByRole('list', { name: '反向链接' })).getByRole('button', { name: 'Backlink to B' }),
      );
    } else {
      await userEvent.click(screen.getByRole('button', { name: 'Page B' }));
    }
    await waitForDocumentRoute(f, f.b);
    expect(screen.queryByRole('textbox', { name: '正文编辑器' })).not.toBeInTheDocument();
    expect(f.gets.filter(id => id === f.b)).toHaveLength(readsBeforeMove);
    expect(f.documents.get(f.a)).toMatchObject({ title: 'A remains editable', revision: 2 });

    await act(async () => f.releaseMove.resolve());
    await waitFor(() => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Body B v1'));
    await renameAndFlush(f, 'B after move', 'A remains editable');

    expect(f.patches.find(patch => patch.id === f.b)?.baseRevision).toBe(1);
    expect(f.documents.get(f.b)).toMatchObject({ revision: 2, title: 'B after move' });
    await expect(f.drafts.get(f.b)).resolves.toBeUndefined();
  },
);

it('releases a failed move gate so an uncached target can load and save normally', async () => {
  const f = fixture({ cachedB: false });
  f.failMove();
  await moveB();
  await f.moveStarted.promise;
  await userEvent.click(screen.getByRole('button', { name: 'Page B' }));
  await waitForDocumentRoute(f, f.b);
  expect(screen.queryByRole('textbox', { name: '正文编辑器' })).not.toBeInTheDocument();

  await act(async () => f.releaseMove.resolve());
  await enterEditMode();
  await renameAndFlush(f, 'B after failed move', 'Page A');

  expect(f.patches.find(patch => patch.id === f.b)?.baseRevision).toBe(1);
  expect(f.documents.get(f.b)).toMatchObject({ title: 'B after failed move', revision: 2 });
});

it('does not replace a newer complete saved snapshot with a delayed older move response', async () => {
  const f = fixture({ remoteRevision: 2, holdResponse: true });
  f.releaseMove.resolve();
  await moveB();
  await f.moveCommitted.promise;
  const newerBody = body(f.blockB, 'Body saved after the move committed');
  await f.api.updateDocument({ documentId: f.b, baseRevision: 2, content: newerBody, title: 'Newer saved B' });
  const completeSavedSnapshot = await f.api.getDocument(f.b);
  f.queryClient.setQueryData(['document', f.b], completeSavedSnapshot);

  await act(async () => f.releaseResponse.resolve());
  await waitFor(() =>
    expect(
      f.queryClient
        .getQueryData<readonly { title: string }[]>(documentTreeQueryKey)
        ?.some(item => item.title === 'Newer saved B'),
    ).toBe(true),
  );
  expect(f.queryClient.getQueryData(['document', f.b])).toEqual(completeSavedSnapshot);
  await userEvent.click(screen.getByRole('button', { name: 'Newer saved B' }));
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent(
      'Body saved after the move committed',
    ),
  );
  await enterEditMode();
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Newer saved B');
});

it('cancels an older in-flight document GET so it cannot overwrite the acknowledged move snapshot', async () => {
  const f = fixture({ cachedB: false, holdFirstBGet: true });
  await enterEditMode();
  const oldFetch = f.queryClient.query({ queryKey: ['document', f.b], queryFn: () => f.api.getDocument(f.b) }).then(
    () => false,
    (error: unknown) => error instanceof CancelledError,
  );
  await f.getStarted.promise;
  await moveB();
  await f.moveStarted.promise;
  expect(await oldFetch).toBe(true);
  await act(async () => f.releaseMove.resolve());
  expect(f.queryClient.getQueryData<DocumentSnapshot>(['document', f.b])).toBeUndefined();
  f.queryClient.setQueryData(['document', f.b], await f.api.getDocument(f.b));

  await act(async () => f.releaseGet.resolve());
  expect(f.queryClient.getQueryData<DocumentSnapshot>(['document', f.b])).toMatchObject({
    revision: 1,
    content: body(f.blockB, 'Body B v1'),
  });
  await userEvent.click(screen.getByRole('button', { name: 'Page B' }));
  await enterEditMode();
  await renameAndFlush(f, 'B after late GET', 'Page A');
  expect(f.patches.find(patch => patch.id === f.b)?.baseRevision).toBe(1);
});

it('preserves the currently mounted editor and its IndexedDB draft through its own pending move', async () => {
  const f = fixture();
  await enterEditMode();
  await userEvent.click(screen.getByRole('button', { name: 'Page B' }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Body B'));
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  await moveB();
  await f.moveStarted.promise;
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBe(editor);
  fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'Typed during own move' } });
  await waitFor(() =>
    expect(f.drafts.get(f.b)).resolves.toMatchObject({ title: 'Typed during own move', baseRevision: 1 }),
  );

  await act(async () => f.releaseMove.resolve());
  await waitFor(() =>
    expect(f.drafts.get(f.b)).resolves.toMatchObject({ title: 'Typed during own move', baseRevision: 1 }),
  );
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBe(editor);
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Typed during own move');
  await userEvent.click(screen.getByRole('button', { name: 'Page A' }));
  await waitFor(() => expect(f.documents.get(f.b)?.revision).toBe(2));
  expect(f.patches.find(patch => patch.id === f.b)).toMatchObject({
    baseRevision: 1,
    content: body(f.blockB, 'Body B v1'),
  });
  await expect(f.drafts.get(f.b)).resolves.toBeUndefined();
});
