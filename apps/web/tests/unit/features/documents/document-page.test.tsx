vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));

import { confirmAction } from '../../../../src/ui/confirm-action';

vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction: vi.fn(async () => false) }));

import { createBackendClient } from '@dontskb/api-client';
import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AgentApplication,
  AgentProvider,
  useAgentSessionStore,
} from '../../../../src/features/agent/agent-provider';
import type { AssetApi, AssetMetadata } from '../../../../src/features/assets/asset-api';
import { DocumentPage } from '../../../../src/features/documents/document-page';
import {
  type DocumentDraft,
  type DraftRepository,
  DraftStore,
  UnsupportedDraftContentVersionError,
} from '../../../../src/features/documents/draft-store';
import { DocumentConflictError, type DocumentUpdate } from '../../../../src/features/documents/save-controller';
import type { Backlink } from '../../../../src/features/documents/use-backlinks';
import {
  type CreateDocumentInput,
  type DocumentApi,
  DocumentNotFoundError,
  type DocumentSnapshot,
  type MoveDocumentInput,
  type MoveDocumentResult,
} from '../../../../src/features/documents/use-document';
import type { DocumentTag, DocumentTagsApi } from '../../../../src/features/documents/use-document-tags';
import type {
  DocumentVersionApi,
  DocumentVersionMetadata,
} from '../../../../src/features/documents/use-document-versions';
import type { DocumentSearchApi } from '../../../../src/features/search/use-document-search';
import type { TrashApi } from '../../../../src/features/trash/trash-api';
import type { DocumentTreeItem } from '../../../../src/features/workspace/document-tree';
import { documentTreeQueryKey } from '../../../../src/features/workspace/use-document-tree';
import { MemoryDraftRepository } from '../../../support/memory-draft-repository';
import { placeCursorAtEnd } from '../../../support/selection';

// The document behavior is supplied through DocumentApi below; navigation metadata
// uses its real generated client with a dedicated, successful HTTP fixture.
vi.mock('../../../../src/app/providers', () => ({
  useApiClient: () => navigationClient,
  useBackendClient: () => navigationClient,
}));
const navigationClient = createBackendClient('http://localhost', async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const path = new URL(request.url).pathname;
  if (path === '/api/v1/navigation')
    return new Response(JSON.stringify({ code: 'success', desc: '成功', data: { favorites: [], recent: [] } }), {
      headers: { 'content-type': 'application/json' },
    });
  if (path.endsWith('/visit') && request.method === 'POST')
    return Response.json({ code: 'success', desc: '成功', data: null });
  if (path === '/api/v1/tags')
    return new Response(JSON.stringify({ code: 'success', desc: '成功', data: [] }), {
      headers: { 'content-type': 'application/json' },
    });
  throw new Error(`Unexpected navigation fixture request ${request.method} ${path}`);
});

const serverContent = documentWithText('server-block', 'Server content');
const localContent = documentWithText('local-block', 'Local draft');
const targetDocumentId = '11111111-1111-4111-8111-111111111111';

it('keeps the same sidebar and collapsed branches while another document loads', async () => {
  const api = new TestDocumentApi();
  api.tree.push({ ...api.tree[0]!, id: 'child', title: 'Child page', parentId: 'doc-1' });
  const pending = deferred<DocumentSnapshot>();
  vi.spyOn(api, 'getDocument').mockImplementation(id =>
    id === 'doc-2' ? pending.promise : Promise.resolve(api.document),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const drafts = new MemoryDraftRepository();
  const view = (id: string) => (
    <QueryClientProvider client={client}>
      <DocumentPage documentId={id} api={api} drafts={drafts} />
    </QueryClientProvider>
  );
  const rendered = render(view('doc-1'));
  await screen.findByRole('textbox', { name: '正文编辑器' });
  await userEvent.click(await screen.findByRole('button', { name: '折叠页面：Today' }));
  const sidebar = screen.getByRole('navigation', { name: '页面列表' });
  const scroll = screen.getByRole('region', { name: '页面树滚动区域' });
  scroll.scrollTop = 120;
  rendered.rerender(view('doc-2'));
  expect(screen.getByRole('navigation', { name: '页面列表' })).toBe(sidebar);
  expect(screen.getByRole('button', { name: '展开页面：Today' })).toBeVisible();
  await act(async () => pending.resolve(documentSnapshot({ id: 'doc-2', title: 'Page two' })));
  await screen.findByRole('textbox', { name: '正文编辑器' });
  expect(screen.getByRole('navigation', { name: '页面列表' })).toBe(sidebar);
  expect(screen.queryByRole('button', { name: 'Child page' })).not.toBeInTheDocument();
  expect(scroll.scrollTop).toBe(120);
});

it('keeps target navigation and title controls stable and read-only during document switching', async () => {
  const api = new TestDocumentApi();
  api.tree[1] = { ...api.tree[1]!, parentId: 'doc-1' };
  const pending = deferred<DocumentSnapshot>();
  vi.spyOn(api, 'getDocument').mockImplementation(id =>
    id === 'doc-2' ? pending.promise : Promise.resolve(api.document),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const drafts = new MemoryDraftRepository();
  const view = (id: string) => (
    <QueryClientProvider client={client}>
      <DocumentPage documentId={id} api={api} drafts={drafts} />
    </QueryClientProvider>
  );
  const rendered = render(view('doc-1'));
  await screen.findByRole('textbox', { name: '正文编辑器' });
  const title = screen.getByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(title).not.toBeDisabled());
  const sidebar = screen.getByRole('navigation', { name: '页面列表' });
  expect(screen.queryByRole('region', { name: '收藏页面' })).not.toBeInTheDocument();
  const favorite = screen.getByRole('button', { name: '收藏页面' });
  expect(screen.queryByRole('navigation', { name: '当前位置' })).not.toBeInTheDocument();

  rendered.rerender(view('doc-2'));
  expect(screen.getByRole('textbox', { name: '页面标题' })).toBe(title);
  expect(title).toHaveValue('Page two');
  expect(title).toBeDisabled();
  expect(screen.queryByRole('textbox', { name: '正文编辑器' })).not.toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: '页面列表' })).toBe(sidebar);
  expect(screen.getByRole('button', { name: '收藏页面' })).toBe(favorite);
  expect(favorite).toBeDisabled();
  expect(screen.getByRole('button', { name: '页面操作' })).toBeDisabled();
  const breadcrumb = screen.getByRole('navigation', { name: '当前位置' });
  expect(within(breadcrumb).getByRole('button', { name: 'Today' })).toBeVisible();
  expect(breadcrumb.querySelector('[aria-current="page"]')).toBeNull();

  await act(async () => pending.resolve(documentSnapshot({ id: 'doc-2', title: 'Page two' })));
  await waitFor(() => expect(title).not.toBeDisabled());
  expect(screen.getByRole('textbox', { name: '页面标题' })).toBe(title);
  expect(screen.getByRole('button', { name: '收藏页面' })).toBe(favorite);
  expect(screen.getByRole('button', { name: '页面操作' })).not.toBeDisabled();
  expect(api.updates).toEqual([]);
});

it('updates the target title from arriving tree metadata before the body loads', async () => {
  const api = new TestDocumentApi();
  api.tree[1] = { ...api.tree[1]!, parentId: 'doc-1' };
  const pendingTree = deferred<readonly DocumentTreeItem[]>();
  const pendingDocument = deferred<DocumentSnapshot>();
  vi.spyOn(api, 'listDocumentTree').mockReturnValue(pendingTree.promise);
  vi.spyOn(api, 'getDocument').mockReturnValue(pendingDocument.promise);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DocumentPage documentId="doc-2" api={api} drafts={new MemoryDraftRepository()} />
    </QueryClientProvider>,
  );
  const title = screen.getByRole('textbox', { name: '页面标题' });
  expect(title).toHaveValue('正在打开页面');
  await act(async () => pendingTree.resolve(api.tree));
  await waitFor(() => expect(title).toHaveValue('Page two'));
  expect(title).toBeDisabled();
  const breadcrumb = screen.getByRole('navigation', { name: '当前位置' });
  expect(within(breadcrumb).getByRole('button', { name: 'Today' })).toBeVisible();
  expect(screen.getByRole('button', { name: '收藏页面' })).toBeDisabled();
  await act(async () => pendingDocument.resolve(documentSnapshot({ id: 'doc-2', title: 'Page two' })));
  await waitFor(() => expect(title).not.toBeDisabled());
});

it('keeps the server canvas mounted but read-only while checking local drafts', async () => {
  const pendingDraft = deferred<DocumentDraft | undefined>();
  const drafts = new DraftStore(`canvas-check-${crypto.randomUUID()}`);
  vi.spyOn(drafts, 'get').mockReturnValue(pendingDraft.promise);
  renderPage({ api: new TestDocumentApi(), drafts });
  const editor = await screen.findByRole('textbox', { name: '正文编辑器' });
  expect(editor).toHaveTextContent('Server content');
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(screen.getByRole('textbox', { name: '页面标题' })).toBeDisabled();
  await act(async () => pendingDraft.resolve(undefined));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBe(editor);
});

async function requestTrash() {
  await userEvent.click(screen.getByRole('button', { name: '页面操作' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '移入回收站' }));
  await userEvent.click(screen.getByRole('button', { name: '确认移入回收站' }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(resolvePromise => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function documentWithText(blockId: string, text: string): EditorDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

function documentSnapshot(overrides: Partial<DocumentSnapshot> = {}): DocumentSnapshot {
  return {
    id: 'doc-1',
    workspaceId: 'workspace-1',
    title: 'Today',
    content: serverContent,
    contentSchemaVersion: 2,
    revision: 3,
    updatedAt: '2026-09-05T00:00:00.000Z',
    ...overrides,
  };
}

class TestDocumentApi implements DocumentApi {
  document = documentSnapshot();
  tree: DocumentTreeItem[] = [
    { id: 'doc-1', workspaceId: 'workspace-1', title: 'Today', parentId: null, sortOrder: 'a', revision: 3 },
    { id: 'doc-2', workspaceId: 'workspace-1', title: 'Page two', parentId: null, sortOrder: 'b', revision: 1 },
  ];
  readonly updates: DocumentUpdate[] = [];
  readonly creates: CreateDocumentInput[] = [];
  backlinks: readonly Backlink[] = [];
  conflictOnUpdate = false;
  getError: Error | undefined;
  updateError: Error | undefined;
  onUpdate: (() => void) | undefined;

  async getDocument(_documentId: string): Promise<DocumentSnapshot> {
    if (this.getError !== undefined) {
      throw this.getError;
    }
    return this.document;
  }

  async updateDocument(update: DocumentUpdate) {
    this.updates.push(update);
    this.onUpdate?.();
    if (this.updateError !== undefined) {
      throw this.updateError;
    }
    if (this.conflictOnUpdate) {
      throw new DocumentConflictError();
    }
    return { revision: update.baseRevision + 1, content: serverContent };
  }

  async createDocument(input: CreateDocumentInput): Promise<DocumentSnapshot> {
    this.creates.push(input);
    return documentSnapshot({ id: 'copy-1', title: input.title, content: input.content, revision: 1 });
  }

  async listDocumentTree(): Promise<readonly DocumentTreeItem[]> {
    return this.tree;
  }

  async listBacklinks(_documentId: string): Promise<readonly Backlink[]> {
    return this.backlinks;
  }

  async moveDocument(input: Parameters<DocumentApi['moveDocument']>[0]): Promise<MoveDocumentResult> {
    const current = this.tree.find(item => item.id === input.documentId);
    if (current === undefined) {
      throw new Error('Missing test document');
    }
    this.tree = this.tree.map(item => (item.id === current.id ? { ...item, parentId: input.targetParentId } : item));
    return this.tree;
  }
}

class RevisionCheckingDocumentApi extends TestDocumentApi {
  readonly moves: MoveDocumentInput[] = [];
  readonly events: string[] = [];
  waitForMove: Promise<void> | undefined;

  constructor() {
    super();
    this.tree = [this.tree[1]!, this.tree[0]!].map((item, index) => ({ ...item, sortOrder: `a${index}` }));
  }

  override async updateDocument(update: DocumentUpdate) {
    this.updates.push(update);
    this.events.push(`save:${update.baseRevision}`);
    if (update.baseRevision !== this.document.revision) throw new DocumentConflictError();
    this.document = {
      ...this.document,
      content: update.content,
      title: update.title ?? this.document.title,
      revision: this.document.revision + 1,
    };
    this.tree = this.tree.map(item =>
      item.id === update.documentId ? { ...item, title: this.document.title, revision: this.document.revision } : item,
    );
    return { revision: this.document.revision, content: this.document.content };
  }

  override async moveDocument(input: MoveDocumentInput) {
    this.moves.push(input);
    this.events.push('move');
    await this.waitForMove;
    const moved = {
      ...this.tree.find(item => item.id === input.documentId)!,
      ...this.document,
      parentId: input.targetParentId,
      sortOrder: 'Zz',
      revision: this.document.revision,
    };
    this.tree = this.tree.map(item => (item.id === input.documentId ? moved : item));
    return this.tree;
  }
}

class TestVersionApi implements DocumentVersionApi {
  readonly metadata: DocumentVersionMetadata = {
    id: 'version-1',
    documentId: 'doc-1',
    revision: 1,
    contentSchemaVersion: 1,
    title: 'Historical title',
    actorId: 'user-1',
    source: 'web',
    reason: 'checkpoint',
    summary: 'Historical title',
    createdAt: '2026-09-05T00:00:00.000Z',
  };
  content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { blockId: 'historical-heading', level: 2 },
        content: [{ type: 'text', text: 'Historical heading' }],
      },
    ],
  };
  readonly checkpoints: number[] = [];
  readonly restores: Array<{ versionId: string; revision: number }> = [];
  restoreWait: Promise<void> | undefined;

  async list() {
    return { items: [this.metadata], nextCursor: null };
  }
  async get() {
    return { ...this.metadata, content: this.content };
  }
  async checkpoint(_documentId: string, baseRevision: number) {
    this.checkpoints.push(baseRevision);
    return { ...this.metadata, revision: baseRevision };
  }
  async restore(_documentId: string, versionId: string, baseRevision: number) {
    this.restores.push({ versionId, revision: baseRevision });
    await this.restoreWait;
    return documentSnapshot({ title: this.metadata.title, content: this.content, revision: baseRevision + 1 });
  }
}

async function moveCurrentPageUp(title = 'Today') {
  const handle = await screen.findByRole('treeitem', { name: title });
  const rows = screen.getByRole('tree', { name: '工作区页面' }).querySelectorAll('li');
  rows.forEach((row, index) => {
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 32, 200, 32));
  });
  handle.focus();
  fireEvent.keyDown(handle, { code: 'Space' });
  await waitFor(() => expect(handle).toHaveAttribute('data-dragging', 'true'));
  fireEvent.keyDown(handle, { code: 'ArrowUp' });
  fireEvent.keyDown(handle, { code: 'Space' });
}

function createDraftStore() {
  const databaseName = `dontskb-page-test-${crypto.randomUUID()}`;
  return new DraftStore(databaseName);
}

class FailingDraftStore extends DraftStore {
  getFailuresRemaining = 0;
  putFailuresRemaining = 0;
  failPut = false;

  override async list(documentId: string): Promise<DocumentDraft[]> {
    if (this.getFailuresRemaining > 0) {
      this.getFailuresRemaining -= 1;
      throw new Error('IndexedDB read failed');
    }
    return super.list(documentId);
  }

  override async put(draft: DocumentDraft): Promise<void> {
    if (this.failPut) {
      throw new Error('IndexedDB write failed');
    }
    if (this.putFailuresRemaining > 0) {
      this.putFailuresRemaining -= 1;
      throw new Error('IndexedDB write failed');
    }
    await super.put(draft);
  }
}

function createFailingDraftStore() {
  return new FailingDraftStore(`dontskb-page-test-${crypto.randomUUID()}`);
}

function renderPage({
  documentId = 'doc-1',
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  api,
  tagsApi,
  drafts,
  onOpenDocument,
  onCreatePage,
  saveDelayMs = 0,
  targetBlockId,
  searchQuery,
  onSearchQueryChange,
  searchApi,
  assetApi,
  versionApi,
  trashApi,
  onTrashed,
  initialViewMode,
}: {
  documentId?: string;
  queryClient?: QueryClient;
  api: DocumentApi;
  initialViewMode?: 'browse' | 'edit';
  tagsApi?: DocumentTagsApi;
  drafts: DraftRepository;
  onOpenDocument?: (documentId: string, blockId?: string) => void;
  onCreatePage?: (parentId: string | null) => void;
  saveDelayMs?: number;
  targetBlockId?: string;
  searchQuery?: string;
  onSearchQueryChange?: (query: string | undefined) => void;
  searchApi?: DocumentSearchApi;
  assetApi?: AssetApi;
  versionApi?: DocumentVersionApi;
  trashApi?: TrashApi;
  onTrashed?: () => void;
}) {
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <DocumentPage
        documentId={documentId}
        api={api}
        tagsApi={tagsApi}
        drafts={drafts}
        saveDelayMs={saveDelayMs}
        onOpenDocument={onOpenDocument}
        onCreatePage={onCreatePage}
        targetBlockId={targetBlockId}
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        searchApi={searchApi}
        assetApi={assetApi}
        versionApi={versionApi}
        trashApi={trashApi}
        onTrashed={onTrashed}
        initialViewMode={initialViewMode}
      />
    </QueryClientProvider>,
  );
  return { ...rendered, queryClient };
}

async function seedDraft(drafts: DraftStore, draft: Partial<DocumentDraft> = {}) {
  await drafts.put({
    documentId: 'doc-1',
    baseRevision: 3,
    draftRevision: 'draft-local',
    content: localContent,
    contentSchemaVersion: 2,
    updatedAt: Date.parse('2026-09-05T00:01:00.000Z'),
    ...draft,
  });
}

async function waitForEditorText(text: string) {
  await waitFor(() => expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent(text));
}

async function openPageDetails() {
  const reveal = screen.queryByRole('button', { name: '展开页面详情' });
  if (reveal) await userEvent.click(reveal);
}

async function advanceTimersByTime(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DocumentPage', () => {
  it('pauses a pending save during title composition and saves only the committed title', async () => {
    const api = new RevisionCheckingDocumentApi();
    const drafts = new MemoryDraftRepository();
    renderPage({ api, drafts, saveDelayMs: 50 });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    fireEvent.change(title, { target: { value: '选字前' } });
    fireEvent.compositionStart(title);
    fireEvent.change(title, { target: { value: "选字前ce'shi" } });
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toMatchObject({ title: '选字前' }));
    await act(async () => new Promise(resolve => setTimeout(resolve, 100)));
    expect(api.events).toEqual([]);
    expect(title).toHaveValue("选字前ce'shi");
    fireEvent.change(title, { target: { value: '选字前测试' } });
    fireEvent.compositionEnd(title, { data: '测试' });
    await waitFor(() => expect(api.document.title).toBe('选字前测试'));
    expect(api.events).toEqual(['save:3']);
    await expect(drafts.get('doc-1')).resolves.toBeUndefined();
  });

  it.each(['offline', 'storage-error', 'conflict'] as const)(
    'blocks both server-backed actions with %s while preserving the local edit',
    async status => {
      const api = new TestDocumentApi();
      api.updateError = status === 'offline' ? new Error('offline') : undefined;
      api.conflictOnUpdate = status === 'conflict';
      const drafts = createFailingDraftStore();
      drafts.failPut = status === 'storage-error';
      const trash = vi.fn();
      renderPage({
        api,
        drafts,
        trashApi: { list: async () => ({ items: [], total: 0, page: 1, pageSize: 50 }), restore: vi.fn(), trash },
      });
      await waitForEditorText('Server content');
      const title = screen.getByRole('textbox', { name: '页面标题' });
      await waitFor(() => expect(title).toBeEnabled());
      fireEvent.change(title, { target: { value: 'Protected local edit' } });
      await waitFor(() =>
        expect(screen.getByLabelText('保存状态')).toHaveTextContent(
          status === 'offline' ? '尚未同步' : status === 'conflict' ? '冲突' : '本地保存失败',
        ),
      );
      if (status === 'conflict') await userEvent.click(screen.getByRole('button', { name: '稍后处理' }));
      await requestTrash();
      expect(trash).not.toHaveBeenCalled();
      expect(title).toHaveValue('Protected local edit');
    },
  );

  it.each(['clear', 'remove'] as const)(
    'does not recreate discarded caches after a late save response (%s)',
    async removal => {
      const api = new TestDocumentApi();
      const response = deferred<{ revision: number; content: EditorDocument }>();
      const update = vi.spyOn(api, 'updateDocument').mockImplementation(() => response.promise);
      const drafts = new MemoryDraftRepository();
      const { unmount, queryClient } = renderPage({ api, drafts });
      await waitForEditorText('Server content');
      const title = screen.getByRole('textbox', { name: '页面标题' });
      await waitFor(() => expect(title).toBeEnabled());
      fireEvent.change(title, { target: { value: 'Late private edit' } });
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      expect(queryClient.getQueryData(['document', 'doc-1'])).toBeDefined();

      unmount();
      if (removal === 'clear') queryClient.clear();
      else {
        queryClient.removeQueries({ queryKey: ['document', 'doc-1'] });
        queryClient.removeQueries({ queryKey: documentTreeQueryKey });
      }
      await act(async () => response.resolve({ revision: 4, content: serverContent }));
      await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeUndefined());
      expect(queryClient.getQueryData(['document', 'doc-1'])).toBeUndefined();
      expect(queryClient.getQueryData(documentTreeQueryKey)).toBeUndefined();
    },
  );

  it('keeps a context tab selected while the deferred document request crosses into the loaded page', async () => {
    const api = new TestDocumentApi();
    const pendingDocument = deferred<DocumentSnapshot>();
    api.getDocument = () => pendingDocument.promise;
    renderPage({ api, drafts: new MemoryDraftRepository() });

    expect((await screen.findByText('正在加载文档…')).closest('[role="status"]')).toBeInTheDocument();
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '反向链接' }));
    expect(screen.getByRole('tab', { name: '反向链接' })).toHaveAttribute('aria-selected', 'true');

    pendingDocument.resolve(api.document);

    expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('Today');
    expect(screen.getByRole('tab', { name: '反向链接' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the live revision after a deduplicated checkpoint returns older immutable metadata', async () => {
    const api = new RevisionCheckingDocumentApi();
    api.document = documentSnapshot({ revision: 2 });
    api.tree = api.tree.map(item => (item.id === api.document.id ? { ...item, revision: 2 } : item));
    const versionApi = new TestVersionApi();
    versionApi.checkpoint = async (_documentId, baseRevision) => {
      versionApi.checkpoints.push(baseRevision);
      return { ...versionApi.metadata, revision: 1 };
    };
    renderPage({ api, versionApi, drafts: new MemoryDraftRepository() });
    await waitForEditorText('Server content');

    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '历史' }));
    await userEvent.click(await screen.findByRole('button', { name: '创建检查点' }));
    await waitFor(() => expect(versionApi.checkpoints).toEqual([2]));
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'After checkpoint' } });

    await waitFor(() => expect(api.document.revision).toBe(3));
    expect(api.events).toEqual(['save:2']);
    expect(screen.queryByRole('dialog', { name: '保存发生冲突' })).not.toBeInTheDocument();
  });

  it('freezes editing during restore, hydrates the returned snapshot and refreshes the live outline', async () => {
    const api = new RevisionCheckingDocumentApi();
    const versionApi = new TestVersionApi();
    const restore = versionApi.restore.bind(versionApi);
    versionApi.restore = async (...args) => {
      const snapshot = await restore(...args);
      api.document = snapshot;
      api.tree = api.tree.map(item =>
        item.id === snapshot.id ? { ...item, title: snapshot.title, revision: snapshot.revision } : item,
      );
      return snapshot;
    };
    let finishRestore!: () => void;
    versionApi.restoreWait = new Promise<void>(resolve => {
      finishRestore = resolve;
    });
    const { queryClient } = renderPage({
      api,
      versionApi,
      drafts: new MemoryDraftRepository(),
    });
    await waitForEditorText('Server content');
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '历史' }));
    await userEvent.click(await screen.findByRole('button', { name: /Historical title/ }));
    await userEvent.click(await screen.findByRole('button', { name: '恢复此版本' }));
    await userEvent.click(screen.getByRole('button', { name: '确认恢复' }));

    const restoredFeedback = vi.fn();
    window.addEventListener('dontskb:document-restored', restoredFeedback, { once: true });
    await waitFor(() => expect(versionApi.restores).toEqual([{ versionId: 'version-1', revision: 3 }]));
    expect(screen.getAllByRole('textbox', { name: '正文编辑器' }).at(-1)).toHaveAttribute('contenteditable', 'false');
    expect(screen.getByRole('textbox', { name: '页面标题' })).toBeDisabled();
    await act(async () => finishRestore());
    await waitFor(() =>
      expect(restoredFeedback).toHaveBeenCalledWith(expect.objectContaining({ detail: { documentId: 'doc-1' } })),
    );
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('textbox', { name: '正文编辑器' })
          .find(editor => editor.getAttribute('contenteditable') === 'true'),
      ).toHaveTextContent('Historical heading'),
    );
    expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Historical title');
    expect(queryClient.getQueryData(['document', 'doc-1'])).toMatchObject({
      title: 'Historical title',
      revision: 4,
      content: versionApi.content,
    });

    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '反向链接' }));
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '目录' }));
    expect(screen.getByRole('button', { name: 'Historical heading' })).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'Edited after restore' } });
    await waitFor(() =>
      expect(api.updates.at(-1)).toMatchObject({
        baseRevision: 4,
        title: 'Edited after restore',
        content: versionApi.content,
      }),
    );
    await waitFor(() =>
      expect(queryClient.getQueryData(['document', 'doc-1'])).toMatchObject({
        title: 'Edited after restore',
        revision: 5,
      }),
    );
  });

  it('disables historical restore while an unfinished upload owns transient file bytes', async () => {
    const versionApi = new TestVersionApi();
    let finishUpload!: (asset: AssetMetadata) => void;
    const assetApi: AssetApi = {
      upload: () =>
        new Promise(resolve => {
          finishUpload = resolve;
        }),
    };
    const trash = vi.fn();
    renderPage({
      api: new TestDocumentApi(),
      versionApi,
      drafts: new MemoryDraftRepository(),
      assetApi,
      trashApi: { list: async () => ({ items: [], total: 0, page: 1, pageSize: 50 }), restore: vi.fn(), trash },
    });
    await waitForEditorText('Server content');
    const picker = document.querySelector<HTMLInputElement>('input[data-asset-kind="image"]');
    await userEvent.upload(picker!, new File(['png'], 'pending.png', { type: 'image/png' }));

    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '历史' }));
    await userEvent.click(await screen.findByRole('button', { name: /Historical title/ }));
    expect(await screen.findByRole('button', { name: '恢复此版本' })).toBeDisabled();
    expect(screen.getByText('请先完成或移除正在上传的文件。')).toBeVisible();

    await requestTrash();
    expect(trash).not.toHaveBeenCalled();

    finishUpload({
      id: '44444444-4444-4444-8444-444444444444',
      filename: 'pending.png',
      mimeType: 'image/png',
      size: 3,
      sha256: 'sha',
      createdAt: '2026-09-05T00:00:00.000Z',
    });
  });
  it('warns before in-app navigation while an upload still owns unsaved file bytes', async () => {
    let finishUpload!: (asset: AssetMetadata) => void;
    const assetApi: AssetApi = {
      upload: () =>
        new Promise(resolve => {
          finishUpload = resolve;
        }),
    };
    const onOpenDocument = vi.fn();
    const confirm = vi.mocked(confirmAction).mockResolvedValue(false);
    renderPage({
      api: new TestDocumentApi(),
      drafts: new MemoryDraftRepository(),
      assetApi,
      onOpenDocument,
    });
    await waitForEditorText('Server content');
    const picker = document.querySelector<HTMLInputElement>('input[data-asset-kind="image"]');
    await userEvent.upload(picker!, new File(['png'], 'pending.png', { type: 'image/png' }));
    expect(screen.getByRole('status', { name: '图片上传状态' })).toBeVisible();

    await userEvent.click(await screen.findByRole('button', { name: /^Page two$/ }));

    expect(confirm).toHaveBeenCalledWith('文件尚未完成上传，离开此页面将取消上传。确定要离开吗？', {
      title: '文件还在上传',
      cancelLabel: '继续等待',
      confirmLabel: '仍然离开',
    });
    expect(onOpenDocument).not.toHaveBeenCalled();
    finishUpload({
      id: '44444444-4444-4444-8444-444444444444',
      filename: 'pending.png',
      mimeType: 'image/png',
      size: 3,
      sha256: 'sha',
      createdAt: '2026-09-05T00:00:00.000Z',
    });
  });

  it('reports a completed save after the application StrictMode effect replay', async () => {
    const api = new RevisionCheckingDocumentApi();
    const drafts = createDraftStore();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <DocumentPage documentId="doc-1" api={api} drafts={drafts} saveDelayMs={0} />
        </QueryClientProvider>
      </StrictMode>,
    );
    await waitForEditorText('Server content');

    await waitFor(() => expect(screen.getByRole('textbox', { name: '页面标题' })).toBeEnabled());
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'Saved after replay' } });

    await waitFor(() => expect(api.document.title).toBe('Saved after replay'));
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeUndefined());
    await waitFor(() => expect(screen.getByLabelText('保存状态')).toHaveTextContent('已保存'));
  });

  it('continues editing the current page after its real tree move without a false revision conflict', async () => {
    const api = new RevisionCheckingDocumentApi();
    const drafts = new MemoryDraftRepository();
    const { queryClient } = renderPage({ api, drafts });
    await waitForEditorText('Server content');

    await moveCurrentPageUp();
    await waitFor(() => expect(api.moves).toHaveLength(1));
    expect(api.document.revision).toBe(3);
    expect(queryClient.getQueryData(['document', 'doc-1'])).toMatchObject({ revision: 3 });
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'After move' } });

    await waitFor(() => expect(api.document.title).toBe('After move'));
    expect(api.events).toEqual(['move', 'save:3']);
    expect(queryClient.getQueryData(['document', 'doc-1'])).toMatchObject({ revision: 4, title: 'After move' });
    expect(screen.queryByRole('dialog', { name: '保存发生冲突' })).not.toBeInTheDocument();
    await expect(drafts.get('doc-1')).resolves.toBeUndefined();
  });

  it('flushes a pending rename before the first move and publishes save acknowledgements to the tree', async () => {
    const api = new RevisionCheckingDocumentApi();
    const drafts = new MemoryDraftRepository();
    const { queryClient } = renderPage({ api, drafts, saveDelayMs: 60_000 });
    await waitForEditorText('Server content');
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'Renamed before move' } });
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toMatchObject({ title: 'Renamed before move' }));

    await moveCurrentPageUp();

    await waitFor(() => expect(api.events).toEqual(['save:3', 'move']));
    await waitFor(() => expect(queryClient.getQueryData(['document', 'doc-1'])).toMatchObject({ revision: 4 }));
    expect(await screen.findByRole('button', { name: 'Renamed before move' })).toBeVisible();
    expect(
      queryClient.getQueryData<readonly DocumentTreeItem[]>(['document-tree'])?.find(item => item.id === 'doc-1'),
    ).toMatchObject({ title: 'Renamed before move', revision: 4 });
  });

  it('updates the tree after autosave so the first later move uses the acknowledged revision', async () => {
    const api = new RevisionCheckingDocumentApi();
    const { queryClient } = renderPage({ api, drafts: new MemoryDraftRepository() });
    await waitForEditorText('Server content');
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'Saved title' } });
    await waitFor(() => expect(api.document.revision).toBe(4));
    expect(await screen.findByRole('button', { name: 'Saved title' })).toBeVisible();
    expect(
      queryClient.getQueryData<readonly DocumentTreeItem[]>(['document-tree'])?.find(item => item.id === 'doc-1'),
    ).toMatchObject({ title: 'Saved title', revision: 4 });

    await moveCurrentPageUp('Saved title');

    await waitFor(() => expect(api.moves).toHaveLength(1));
    expect(api.document.revision).toBe(4);
    expect(api.events).toEqual(['save:3', 'move']);
  });

  it('retains and rebases edits typed while a move is pending before flushing the next navigation', async () => {
    const api = new RevisionCheckingDocumentApi();
    let finishMove!: () => void;
    api.waitForMove = new Promise<void>(resolve => {
      finishMove = resolve;
    });
    const drafts = new MemoryDraftRepository();
    const opened: string[] = [];
    renderPage({ api, drafts, saveDelayMs: 60_000, onOpenDocument: id => opened.push(id) });
    await waitForEditorText('Server content');
    await moveCurrentPageUp();
    await waitFor(() => expect(api.moves).toHaveLength(1));
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'Typed during move' } });
    await waitFor(() =>
      expect(drafts.get('doc-1')).resolves.toMatchObject({ title: 'Typed during move', baseRevision: 3 }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Page two' }));
    expect(opened).toEqual([]);
    expect(api.updates).toHaveLength(0);

    await act(async () => finishMove());

    await waitFor(() => expect(opened).toEqual(['doc-2']));
    expect(api.events).toEqual(['move', 'save:3']);
    expect(api.document.title).toBe('Typed during move');
    expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Typed during move');
    await expect(drafts.get('doc-1')).resolves.toBeUndefined();
  });

  it('loads document tags only after the Properties panel is opened', async () => {
    const api = new TestDocumentApi();
    const tagsApi = {
      listWorkspaceTags: vi.fn(async () => []),
      listDocumentTags: vi.fn(async () => [{ name: 'TypeScript', normalizedName: 'typescript' }]),
      replaceDocumentTags: vi.fn(async () => []),
    } satisfies DocumentTagsApi;
    renderPage({ api, tagsApi, drafts: new MemoryDraftRepository() });
    await waitForEditorText('Server content');

    expect(tagsApi.listDocumentTags).not.toHaveBeenCalled();
    expect(tagsApi.listWorkspaceTags).not.toHaveBeenCalled();

    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '属性' }));

    expect(await screen.findByText('TypeScript')).toBeVisible();
    expect(tagsApi.listDocumentTags).toHaveBeenCalledWith('doc-1');
    expect(tagsApi.listWorkspaceTags).toHaveBeenCalledWith(undefined);
  });

  it('keeps the real editor and autosave usable while a tag PUT is pending', async () => {
    const api = new TestDocumentApi();
    let serverTags: readonly DocumentTag[] = [];
    let finishTagSave!: (tags: readonly DocumentTag[]) => void;
    const pendingTagSave = new Promise<readonly DocumentTag[]>(resolve => {
      finishTagSave = resolve;
    });
    const tagsApi = {
      listWorkspaceTags: vi.fn(async () => []),
      listDocumentTags: vi.fn(async () => serverTags),
      replaceDocumentTags: vi.fn(() => pendingTagSave),
    } satisfies DocumentTagsApi;
    renderPage({ api, tagsApi, drafts: new MemoryDraftRepository() });
    await waitForEditorText('Server content');
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '属性' }));
    const tagInput = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.type(tagInput, 'Pending{Enter}');
    expect(await screen.findByText('Pending')).toBeVisible();
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' while tags save');

    await waitFor(() => expect(editor).toHaveTextContent('Server content while tags save'));
    await waitFor(() => expect(api.updates).toHaveLength(1));
    expect(tagsApi.replaceDocumentTags).toHaveBeenCalledWith('doc-1', ['Pending']);

    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '反向链接' }));
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '属性' }));
    expect(await screen.findByText('Pending')).toBeVisible();
    const reopenedInput = screen.getByRole('combobox', { name: '添加标签' });
    expect(reopenedInput).toHaveAttribute('aria-busy', 'true');

    await userEvent.type(reopenedInput, 'Second{Enter}');
    expect(tagsApi.replaceDocumentTags).toHaveBeenCalledTimes(1);

    serverTags = [{ name: 'Pending', normalizedName: 'pending' }];
    await act(async () => finishTagSave(serverTags));
    await waitFor(() => expect(reopenedInput).toHaveAttribute('aria-busy', 'false'));
    expect(screen.getByText('Pending')).toBeVisible();
  });

  it('rolls back and reports a tag PUT failure after the Properties editor remounts', async () => {
    const api = new TestDocumentApi();
    const serverTags = [{ name: 'Keep', normalizedName: 'keep' }];
    let failTagSave!: (reason: unknown) => void;
    const pendingTagSave = new Promise<readonly DocumentTag[]>((_resolve, reject) => {
      failTagSave = reject;
    });
    const tagsApi = {
      listWorkspaceTags: vi.fn(async () => serverTags),
      listDocumentTags: vi.fn(async () => serverTags),
      replaceDocumentTags: vi.fn(() => pendingTagSave),
    } satisfies DocumentTagsApi;
    renderPage({ api, tagsApi, drafts: new MemoryDraftRepository() });
    await waitForEditorText('Server content');
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '属性' }));

    const input = await screen.findByRole('combobox', { name: '添加标签' });
    await userEvent.type(input, 'Optimistic{Enter}');
    expect(await screen.findByText('Optimistic')).toBeVisible();

    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '反向链接' }));
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '属性' }));
    expect(await screen.findByText('Optimistic')).toBeVisible();

    await act(async () => failTagSave(new Error('network unavailable')));

    expect(await screen.findByRole('alert')).toHaveTextContent('无法保存标签');
    expect(screen.getByText('Keep')).toBeVisible();
    expect(screen.queryByText('Optimistic')).not.toBeInTheDocument();
  });

  it('builds the [[ picker from the real page tree and creates a page-level link', async () => {
    const user = userEvent.setup();
    const api = new TestDocumentApi();
    api.tree.push({
      id: targetDocumentId,
      workspaceId: 'workspace-1',
      title: 'Architecture notes',
      parentId: null,
      sortOrder: 'c',
      revision: 1,
    });
    renderPage({ api, drafts: new MemoryDraftRepository() });
    await waitForEditorText('Server content');
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    await user.click(editor);
    placeCursorAtEnd(editor);

    await user.keyboard(' ');
    await user.keyboard('[[');
    await user.keyboard('[[');
    await user.keyboard('Arch{Enter}');

    const link = await screen.findByRole('link', { name: 'Architecture notes' });
    expect(link).toHaveAttribute('href', `/documents/${targetDocumentId}`);
    expect(link).not.toHaveAttribute('data-target-block-id');
  });

  it('jumps within the current page without waiting for a departure checkpoint', async () => {
    const api = new TestDocumentApi();
    api.document = documentSnapshot({
      content: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { blockId: 'outline-heading', level: 2 },
            content: [{ type: 'text', text: '当前页标题' }],
          },
          { type: 'paragraph', attrs: { blockId: 'outline-body' }, content: [{ type: 'text', text: '正文' }] },
        ],
      },
    });
    const versionApi = new TestVersionApi();
    const checkpoint = vi.fn(() => new Promise<never>(() => undefined));
    versionApi.checkpoint = checkpoint;
    const open = vi.fn();
    renderPage({ api, versionApi, drafts: new MemoryDraftRepository(), onOpenDocument: open });
    await waitForEditorText('当前页标题');
    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '目录' }));
    await userEvent.click(screen.getByRole('button', { name: '当前页标题' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('doc-1', 'outline-heading'));
    expect(checkpoint).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '当前页标题' }));
    expect(open).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      name: 'flushes pending edits before opening an internal link with its block target',
      prepare: (api: TestDocumentApi) => {
        api.document = documentSnapshot({
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                attrs: { blockId: 'source-block' },
                content: [
                  {
                    type: 'internalLink',
                    attrs: {
                      targetDocumentId,
                      targetBlockId: 'target-block',
                      label: 'Target page',
                    },
                  },
                ],
              },
            ],
          },
        });
        return {
          waitForText: 'Target page',
          block: 'target-block',
          trigger: async () => {
            await userEvent.click(screen.getByRole('link', { name: 'Target page' }));
          },
        };
      },
    },
    {
      name: 'flushes pending edits before opening a backlink source block',
      prepare: (api: TestDocumentApi) => {
        api.backlinks = [
          {
            sourceDocumentId: targetDocumentId,
            sourceTitle: 'Architecture notes',
            sourceBlockId: 'source-block',
            targetBlockId: null,
          },
        ];
        return {
          waitForText: 'Server content',
          block: 'source-block',
          trigger: async () => {
            await openPageDetails();
            await userEvent.click(screen.getByRole('tab', { name: '反向链接' }));
            await screen.findByRole('button', { name: 'Architecture notes' });
            await userEvent.click(await screen.findByRole('button', { name: '定位引用 1' }));
          },
        };
      },
    },
  ])('$name', async ({ prepare }) => {
    const api = new TestDocumentApi();
    const { waitForText, block, trigger } = prepare(api);
    const drafts = new MemoryDraftRepository();
    const events: string[] = [];
    api.onUpdate = () => events.push('flush');
    renderPage({
      api,
      drafts,
      saveDelayMs: 60_000,
      onOpenDocument: (documentId, blockId) => events.push(`navigate:${documentId}:${blockId}`),
    });
    await waitForEditorText(waitForText);
    await userEvent.clear(screen.getByRole('textbox', { name: '页面标题' }));
    await userEvent.type(screen.getByRole('textbox', { name: '页面标题' }), 'Changed title');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());

    await trigger();

    await waitFor(() => expect(events).toEqual(['flush', `navigate:${targetDocumentId}:${block}`]));
  });

  it('flushes before any route callback and still opens a search result block after save failure', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    const events: string[] = [];
    api.onUpdate = () => events.push('flush');
    api.updateError = new Error('network unavailable');
    const searchApi: DocumentSearchApi = {
      searchDocuments: async () => ({
        items: [
          {
            type: 'document',
            documentId: targetDocumentId,
            title: 'Architecture notes',
            snippet: 'Architecture context',
            sourceBlockId: 'architecture-block',
            matchedBy: 'body',
            score: 8,
            updatedAt: '2026-09-05T00:00:00.000Z',
          },
        ],
        nextCursor: null,
      }),
    };
    renderPage({
      api,
      drafts,
      saveDelayMs: 60_000,
      searchQuery: 'architecture',
      searchApi,
      onSearchQueryChange: query => events.push(query === undefined ? 'clear-q' : `q:${query}`),
      onOpenDocument: (documentId, blockId) => events.push(`navigate:${documentId}:${blockId}`),
    });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Unsaved search navigation');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());

    await userEvent.click(await screen.findByRole('option', { name: /Architecture notes/ }));

    await waitFor(() => expect(events).toEqual(['flush', `navigate:${targetDocumentId}:architecture-block`]));
    await expect(drafts.get('doc-1')).resolves.toBeDefined();
  });

  it('centers and flashes a route-owned block target, then removes the flash', async () => {
    const api = new TestDocumentApi();
    const scrollIntoView = vi.fn();
    const cssEscape = vi.fn((value: string) => value);
    Object.defineProperty(globalThis, 'CSS', {
      configurable: true,
      value: { escape: cssEscape },
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    renderPage({
      api,
      drafts: new MemoryDraftRepository(),
      targetBlockId: 'server-block',
    });

    await waitForEditorText('Server content');
    const target = document.querySelector<HTMLElement>('[data-blockid="server-block"]');
    if (target === null) {
      throw new Error('Expected the requested block to be rendered');
    }
    expect(cssEscape).toHaveBeenCalledWith('server-block');
    await waitFor(() =>
      expect(
        scrollIntoView.mock.calls.map((args, index) => ({
          element: scrollIntoView.mock.contexts[index],
          options: args[0],
        })),
      ).toContainEqual({ element: target, options: { block: 'center' } }),
    );
    expect(target).toHaveClass('block-target-flash');

    fireEvent.animationEnd(target);
    expect(target).not.toHaveClass('block-target-flash');
  });

  it('keeps the editor usable when a route-owned block target no longer exists', async () => {
    Object.defineProperty(globalThis, 'CSS', {
      configurable: true,
      value: { escape: (value: string) => value },
    });
    renderPage({
      api: new TestDocumentApi(),
      drafts: new MemoryDraftRepository(),
      targetBlockId: 'deleted-block',
    });

    await waitForEditorText('Server content');
    expect(await screen.findByText('目标块已不存在')).toBeVisible();
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
  });

  it('flushes a pending edit before page-tree navigation', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    const events: string[] = [];
    api.onUpdate = () => events.push('flush');
    renderPage({
      api,
      drafts,
      saveDelayMs: 60_000,
      onOpenDocument: () => events.push('navigate'),
    });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Changed title');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());

    await userEvent.click(await screen.findByRole('button', { name: 'Page two' }));

    await waitFor(() => expect(events).toEqual(['flush', 'navigate']));
  });

  it('retains the local draft and still navigates when flush cannot save', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    const openedDocuments: string[] = [];
    api.updateError = new Error('network unavailable');
    renderPage({
      api,
      drafts,
      saveDelayMs: 60_000,
      onOpenDocument: documentId => openedDocuments.push(documentId),
    });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Draft survives');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());
    await userEvent.click(await screen.findByRole('button', { name: 'Page two' }));

    await waitFor(() => expect(openedDocuments).toEqual(['doc-2']));
    await expect(drafts.get('doc-1')).resolves.toBeDefined();
  });

  it('retries a failed server save from the visible status notice and clears only the confirmed draft', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    api.updateError = new Error('network unavailable');
    renderPage({ api, drafts });
    await waitForEditorText('Server content');
    await userEvent.type(screen.getByRole('textbox', { name: '页面标题' }), ' offline edit');
    await waitFor(() => expect(screen.getByLabelText('保存状态')).toHaveTextContent('尚未同步'));
    expect(screen.getByText('修改已保存在本机，暂未同步到服务器。请检查网络后重试。')).toBeVisible();
    await expect(drafts.get('doc-1')).resolves.toBeDefined();
    api.updateError = undefined;
    await userEvent.click(screen.getByRole('button', { name: '重试保存' }));
    await waitFor(() => expect(screen.getByLabelText('保存状态')).toHaveTextContent('已保存'));
    await expect(drafts.get('doc-1')).resolves.toBeUndefined();
  });

  it('waits for a pending edit to flush before creating and navigating to a new page', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    const events: string[] = [];
    let finishFlush!: () => void;
    const flushGate = new Promise<void>(resolve => {
      finishFlush = resolve;
    });
    api.updateDocument = async update => {
      api.updates.push(update);
      events.push('flush-start');
      await flushGate;
      events.push('flush-complete');
      return { revision: update.baseRevision + 1, content: serverContent };
    };
    renderPage({
      api,
      drafts,
      saveDelayMs: 60_000,
      onCreatePage: async () => {
        events.push('create');
        await Promise.resolve();
        events.push('navigate');
      },
    });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await waitFor(() => expect(title).toBeEnabled());
    await userEvent.clear(title);
    await userEvent.type(title, 'Changed before create');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());

    await userEvent.click(screen.getByRole('button', { name: '新建文章' }));

    expect(events).toEqual(['flush-start']);
    finishFlush();
    await waitFor(() => expect(events).toEqual(['flush-start', 'flush-complete', 'create', 'navigate']));
  });

  it('flushes the pending draft before trashing with the confirmed revision and then leaves the document', async () => {
    const api = new RevisionCheckingDocumentApi();
    const drafts = new MemoryDraftRepository();
    const onTrashed = vi.fn();
    const trash = vi.fn(async (_documentId: string, baseRevision: number) => {
      api.events.push(`trash:${baseRevision}`);
      return { revision: baseRevision + 1 };
    });
    const trashApi: TrashApi = {
      list: async () => ({ items: [], total: 0, page: 1, pageSize: 50 }),
      restore: vi.fn(),
      trash,
    };
    renderPage({ api, drafts, saveDelayMs: 60_000, trashApi, onTrashed });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await waitFor(() => expect(title).toBeEnabled());
    await userEvent.clear(title);
    await userEvent.type(title, 'Ready for trash');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());

    await requestTrash();

    await waitFor(() => expect(api.events).toEqual(['save:3', 'trash:4']));
    expect(trash).toHaveBeenCalledWith('doc-1', 4);
    expect(onTrashed).toHaveBeenCalledTimes(1);
    await expect(drafts.get('doc-1')).resolves.toBeUndefined();
  });

  it('keeps active child documents and their local drafts when only the parent is trashed', async () => {
    const api = new RevisionCheckingDocumentApi();
    api.tree = [
      { id: 'doc-1', workspaceId: 'workspace-1', title: 'Parent', parentId: null, sortOrder: 'a', revision: 3 },
      {
        id: 'child-1',
        workspaceId: 'workspace-1',
        title: 'Visited child',
        parentId: 'doc-1',
        sortOrder: 'a',
        revision: 2,
      },
    ];
    const drafts = new MemoryDraftRepository();
    await drafts.put({
      documentId: 'child-1',
      baseRevision: 2,
      draftRevision: 'child-local',
      content: documentWithText('child-local-block', 'Child local draft'),
      contentSchemaVersion: 2,
      updatedAt: Date.now(),
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(
      ['document', 'child-1'],
      documentSnapshot({ id: 'child-1', title: 'Visited child', revision: 2 }),
    );
    const trash = vi.fn(async (_documentId: string, _baseRevision: number) => ({ revision: 41 }));
    const onTrashed = vi.fn();
    renderPage({
      api,
      drafts,
      queryClient,
      trashApi: { list: async () => ({ items: [], total: 0, page: 1, pageSize: 50 }), restore: vi.fn(), trash },
      onTrashed,
    });
    await waitForEditorText('Server content');
    await screen.findByText('Visited child');

    await requestTrash();

    await waitFor(() => expect(onTrashed).toHaveBeenCalledTimes(1));
    expect(queryClient.getQueryData(['document-trash', 'undo'])).toMatchObject({
      documentId: 'doc-1',
      revision: 41,
      restoreScope: 'single-document',
    });
    expect(queryClient.getQueryData(['document', 'child-1'])).toMatchObject({ id: 'child-1', revision: 2 });
    await expect(drafts.get('child-1')).resolves.toMatchObject({ draftRevision: 'child-local' });

    cleanup();
    api.getError = new DocumentNotFoundError();
    renderPage({ documentId: 'child-1', api, drafts, queryClient });
    expect(await screen.findByRole('alert')).toHaveTextContent('无法加载此文档');
    expect(screen.queryByRole('textbox', { name: '正文编辑器' })).not.toBeInTheDocument();
    await expect(drafts.get('child-1')).resolves.toMatchObject({ draftRevision: 'child-local' });
  });

  it('does not keep a cached document editable after a background reload fails', async () => {
    const api = new TestDocumentApi();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(['document', 'doc-1'], api.document);
    api.getError = new DocumentNotFoundError();

    renderPage({ api, drafts: new MemoryDraftRepository(), queryClient });

    expect(await screen.findByRole('alert')).toHaveTextContent('无法加载此文档');
    expect(screen.queryByRole('textbox', { name: '正文编辑器' })).not.toBeInTheDocument();
  });

  it('keeps a local draft when another tab has already trashed the page', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    api.updateError = new Error('document not found');
    const trash = vi.fn();
    renderPage({
      api,
      drafts,
      saveDelayMs: 60_000,
      trashApi: { list: async () => ({ items: [], total: 0, page: 1, pageSize: 50 }), restore: vi.fn(), trash },
    });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await waitFor(() => expect(title).toBeEnabled());
    await userEvent.type(title, ' remains local');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());

    await requestTrash();

    expect(await screen.findByRole('alert')).toHaveTextContent('本地草稿仍保留');
    expect(trash).not.toHaveBeenCalled();
    await expect(drafts.get('doc-1')).resolves.toBeDefined();
  });

  it('retains the draft and still creates and navigates after a flush failure', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    const events: string[] = [];
    api.updateDocument = async update => {
      api.updates.push(update);
      events.push('flush-failed');
      throw new Error('network unavailable');
    };
    renderPage({
      api,
      drafts,
      saveDelayMs: 60_000,
      onCreatePage: async () => {
        events.push(`create:${screen.getByLabelText('保存状态').textContent}`);
        await Promise.resolve();
        events.push('navigate');
      },
    });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Draft survives create');
    await waitFor(() => expect(drafts.get('doc-1')).resolves.toBeDefined());

    await userEvent.click(screen.getByRole('button', { name: '新建文章' }));

    await waitFor(() => expect(events).toEqual(['flush-failed', 'create:尚未同步', 'navigate']));
    await expect(drafts.get('doc-1')).resolves.toBeDefined();
  });

  it('offers a newer IndexedDB draft and restores it only after confirmation', async () => {
    const api = new TestDocumentApi();
    const drafts = createDraftStore();
    await seedDraft(drafts);
    renderPage({ api, drafts });

    expect(await screen.findByRole('dialog', { name: '发现本地草稿' })).toBeVisible();
    expect(screen.getByRole('region', { name: '本机与服务器版本对比' })).toHaveTextContent('Local draft');
    expect(screen.getByText('本设备未同步的修改')).toBeVisible();
    expect(screen.getByText('服务器已保存版本')).toBeVisible();
    expect(screen.getByRole('button', { name: '继续编辑本机草稿' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: '正文编辑器' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '继续编辑本机草稿' }));

    await waitForEditorText('Local draft');
  });

  it('retains the recovery choice after draft deletion fails and can retry accepting the server', async () => {
    const drafts = createDraftStore();
    await seedDraft(drafts);
    const deletion = vi.spyOn(drafts, 'delete').mockRejectedValueOnce(new Error('storage unavailable'));
    renderPage({ api: new TestDocumentApi(), drafts });
    await screen.findByRole('dialog', { name: '发现本地草稿' });
    await userEvent.click(screen.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('无法清除本地草稿');
    expect(await drafts.get('doc-1')).toBeDefined();
    expect(screen.getByRole('dialog', { name: '发现本地草稿' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));
    await waitForEditorText('Server content');
    expect(deletion).toHaveBeenCalledTimes(2);
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('treats a draft from another server revision as a conflict instead of restoring it', async () => {
    const api = new TestDocumentApi();
    const drafts = createDraftStore();
    await seedDraft(drafts, { baseRevision: 2 });
    renderPage({ api, drafts });

    expect(await screen.findByRole('dialog', { name: '草稿版本冲突' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '继续编辑本机草稿' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'false');

    await userEvent.click(screen.getByRole('button', { name: '稍后处理' }));

    expect(screen.queryByRole('dialog', { name: '草稿版本冲突' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('保存状态')).toHaveTextContent('冲突');
    expect(await drafts.get('doc-1')).toMatchObject({ baseRevision: 2, content: localContent });

    await userEvent.click(screen.getByRole('button', { name: '冲突' }));
    await userEvent.click(screen.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));
    await waitForEditorText('Server content');
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('shows a recoverable local-draft error instead of loading forever when IndexedDB read fails', async () => {
    const api = new TestDocumentApi();
    const drafts = createFailingDraftStore();
    drafts.getFailuresRemaining = 1;
    renderPage({ api, drafts });

    expect(await screen.findByRole('alert')).toHaveTextContent('本地草稿不可用');
    expect(screen.getByRole('button', { name: '重试读取草稿' })).toBeVisible();
    expect(screen.getByRole('button', { name: '继续编辑' })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: '重试读取草稿' }));
    await waitForEditorText('Server content');
  });

  it('blocks title and body writes while an unsupported future draft remains recoverable', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    const versionApi = new TestVersionApi();
    vi.spyOn(drafts, 'get').mockRejectedValue(new UnsupportedDraftContentVersionError('doc-1', 999));
    renderPage({ api, drafts, versionApi });

    expect(await screen.findByRole('alert')).toHaveTextContent('较新的内容版本（999）');
    expect(screen.getByRole('alert')).toHaveTextContent('草稿原始数据仍保留在本机');
    expect(screen.getByRole('button', { name: '重试读取草稿' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '继续编辑' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '正文编辑器' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '页面标题' })).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: '页面标题' }), ' unsafe edit');
    expect(api.updates).toEqual([]);

    await openPageDetails();
    await userEvent.click(screen.getByRole('tab', { name: '历史' }));
    await userEvent.click(await screen.findByRole('button', { name: /Historical title/ }));
    expect(await screen.findByRole('button', { name: '恢复此版本' })).toBeDisabled();
    expect(screen.getByText('请先升级 DontsKb 并恢复较新版本的本地草稿。')).toBeVisible();
    expect(versionApi.restores).toEqual([]);
  });

  it('discards a recovery draft only when the server version is chosen after a slow draft read', async () => {
    const api = new TestDocumentApi();
    const drafts = createDraftStore();
    await seedDraft(drafts);
    const listDrafts = drafts.list.bind(drafts);
    vi.spyOn(drafts, 'list').mockImplementationOnce(async documentId => {
      await new Promise(resolve => setTimeout(resolve, 1_500));
      return listDrafts(documentId);
    });
    renderPage({ api, drafts });

    // IndexedDB recovery has its own async boundary; a shared runner can exceed
    // Testing Library's default one-second query budget before this dialog exists.
    const recovery = await screen.findByRole('dialog', { name: '发现本地草稿' }, { timeout: 5_000 });
    expect(await drafts.get('doc-1')).toBeDefined();
    await userEvent.click(within(recovery).getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));

    await waitForEditorText('Server content');
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('advances the saved baseline without replacing content still being typed', async () => {
    const api = new TestDocumentApi();
    const drafts = createDraftStore();
    const { queryClient } = renderPage({ api, drafts });
    await waitForEditorText('Server content');
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));

    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' local');

    await waitFor(() => expect(screen.getByLabelText('保存状态')).toHaveTextContent('已保存'));
    expect(editor).toHaveTextContent('Server content local');
    expect(api.updates.at(-1)?.baseRevision).toBe(3);
    expect(queryClient.getQueryData<DocumentSnapshot>(['document', 'doc-1'])).toMatchObject({
      content: api.updates.at(-1)?.content,
      revision: 4,
    });
  });

  it('persists an IME draft but waits until composition ends before saving final content once', async () => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    renderPage({ api, drafts, saveDelayMs: 800 });
    await waitForEditorText('Server content');

    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    vi.useFakeTimers();
    const paragraph = editor.querySelector('p');
    if (paragraph === null) {
      throw new Error('Expected an editable paragraph');
    }
    fireEvent.compositionStart(editor);
    paragraph.textContent = 'Server content 中文完成';
    fireEvent.input(editor, {
      data: '中文完成',
      inputType: 'insertCompositionText',
      isComposing: true,
    });
    placeCursorAtEnd(editor);
    await advanceTimersByTime(0);

    const composingDraft = await drafts.get('doc-1');
    expect(composingDraft).toBeDefined();
    expect(extractPlainText(composingDraft!.content)).toBe('Server content 中文完成');

    await advanceTimersByTime(1_600);
    expect(api.updates).toHaveLength(0);

    fireEvent.compositionEnd(editor, { data: '中文完成' });
    await advanceTimersByTime(799);
    expect(api.updates).toHaveLength(0);
    await advanceTimersByTime(1);

    expect(api.updates).toHaveLength(1);
    expect(extractPlainText(api.updates[0]!.content)).toBe('Server content 中文完成');
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('keeps a conflict draft when dismissed and can preserve it as a new document', async () => {
    const api = new TestDocumentApi();
    api.conflictOnUpdate = true;
    const drafts = createDraftStore();
    const openedDocuments: string[] = [];
    renderPage({ api, drafts, onOpenDocument: documentId => openedDocuments.push(documentId) });
    await waitForEditorText('Server content');

    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' local conflict');
    expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: '稍后处理' }));
    expect(screen.queryByRole('dialog', { name: '保存冲突' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('保存状态')).toHaveTextContent('冲突');
    expect(await drafts.get('doc-1')).toMatchObject({ baseRevision: 3 });

    await userEvent.click(screen.getByRole('button', { name: '冲突' }));
    await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));

    await waitFor(() => expect(openedDocuments).toEqual(['copy-1']));
    expect(api.creates).toHaveLength(1);
    expect(api.creates[0]?.content).toEqual(api.updates.at(-1)?.content);
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('compares the latest server content without acknowledging or replacing the local conflict draft', async () => {
    const api = new TestDocumentApi();
    api.conflictOnUpdate = true;
    const drafts = new MemoryDraftRepository();
    const { queryClient } = renderPage({ api, drafts, saveDelayMs: 0 });
    await waitForEditorText('Server content');
    const title = screen.getByRole('textbox', { name: '页面标题' });
    await waitFor(() => expect(title).toBeEnabled());
    api.document = documentSnapshot({
      title: 'Another device',
      content: documentWithText('latest', 'Latest remote body'),
      revision: 19,
    });
    fireEvent.change(title, { target: { value: 'My local title' } });
    await screen.findByRole('dialog', { name: '保存冲突' });
    const comparison = screen.getByRole('region', { name: '本机与服务器版本对比' });
    await waitFor(() => expect(comparison).toHaveTextContent('Latest remote body'));
    expect(comparison).toHaveTextContent('My local title');
    expect(title).toHaveValue('My local title');
    expect(queryClient.getQueryData(['document', 'doc-1'])).toMatchObject({ revision: 3 });
    await expect(drafts.get('doc-1')).resolves.toMatchObject({ baseRevision: 3, title: 'My local title' });
    expect(api.creates).toEqual([]);
  });

  it('reloads the remote content only when the server version resolves a conflict', async () => {
    const api = new TestDocumentApi();
    api.conflictOnUpdate = true;
    const drafts = createDraftStore();
    const { queryClient } = renderPage({ api, drafts });
    await waitForEditorText('Server content');

    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' local conflict');
    expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();
    api.document = documentSnapshot({
      content: documentWithText('remote-block', 'Remote winner'),
      revision: 7,
      title: 'Remote title',
    });

    await userEvent.click(screen.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));

    await waitForEditorText('Remote winner');
    expect(screen.getByLabelText('保存状态')).toHaveTextContent('已保存');
    expect(await drafts.get('doc-1')).toBeUndefined();
    expect(queryClient.getQueryData(['document', 'doc-1'])).toMatchObject({ title: 'Remote title', revision: 7 });
    expect(queryClient.getQueryData(documentTreeQueryKey)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'doc-1', title: 'Remote title', revision: 7 })]),
    );
  });

  it('does not use cached query data or delete the draft when conflict refetch fails', async () => {
    const api = new TestDocumentApi();
    api.conflictOnUpdate = true;
    const drafts = createDraftStore();
    renderPage({ api, drafts });
    await waitForEditorText('Server content');

    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' local conflict');
    expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();
    api.getError = new Error('refetch failed');

    await userEvent.click(screen.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('无法加载服务器版本，请重试');
    expect(editor).toHaveTextContent('Server content local conflict');
    expect(screen.getByLabelText('保存状态')).toHaveTextContent('冲突');
    expect(await drafts.get('doc-1')).toBeDefined();

    api.getError = undefined;
    api.document = documentSnapshot({
      content: documentWithText('remote-block', 'Remote winner'),
      revision: 7,
    });
    await userEvent.click(screen.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));
    await waitForEditorText('Remote winner');
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('warns before unload after draft storage fails and can retry the durable write', async () => {
    const api = new TestDocumentApi();
    const drafts = createFailingDraftStore();
    drafts.failPut = true;
    renderPage({ api, drafts });
    await waitForEditorText('Server content');

    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' unsafe');

    expect(await screen.findByRole('alert')).toHaveTextContent('本地草稿保存失败');
    expect(api.updates).toHaveLength(0);
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    expect(window.dispatchEvent(beforeUnload)).toBe(false);
    expect(beforeUnload.defaultPrevented).toBe(true);

    drafts.failPut = false;
    await userEvent.click(screen.getByRole('button', { name: '重试保存草稿' }));
    await waitFor(() => expect(screen.getByLabelText('保存状态')).toHaveTextContent('已保存'));
    expect(api.updates).toHaveLength(1);
    expect(await drafts.get('doc-1')).toBeUndefined();
    const savedBeforeUnload = new Event('beforeunload', { cancelable: true });
    expect(window.dispatchEvent(savedBeforeUnload)).toBe(true);
    expect(savedBeforeUnload.defaultPrevented).toBe(false);
  });
});

it.each(['navigate', 'create'] as const)(
  'protects non-durable edits before %s and allows an explicit discard',
  async action => {
    const api = new TestDocumentApi();
    const drafts = new MemoryDraftRepository();
    vi.spyOn(drafts, 'put').mockRejectedValue(new Error('QuotaExceededError'));
    const navigate = vi.fn();
    const create = vi.fn();
    const confirm = vi.mocked(confirmAction).mockResolvedValue(false);
    renderPage({ api, drafts, onOpenDocument: navigate, onCreatePage: create });
    await waitForEditorText('Server content');
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: 'ONLY IN MEMORY' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('本地草稿保存失败');
    const button = screen.getByRole('button', { name: action === 'navigate' ? 'Page two' : '新建文章' });
    await userEvent.click(button);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('尚未安全保存'), {
      title: '修改尚未安全保存',
      cancelLabel: '继续编辑',
      confirmLabel: '仍然离开',
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('ONLY IN MEMORY');
    expect(api.updates).toHaveLength(0);
    confirm.mockResolvedValue(true);
    await userEvent.click(button);
    await waitFor(() => expect(action === 'navigate' ? navigate : create).toHaveBeenCalledTimes(1));
  },
);

it('adopts an external snapshot in an untouched editor and saves against its revision', async () => {
  const api = new TestDocumentApi();
  const { queryClient } = renderPage({ api, drafts: new MemoryDraftRepository() });
  const editor = await screen.findByRole('textbox', { name: '正文编辑器' });
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  api.document = documentSnapshot({ revision: 4, title: 'External title', content: localContent });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document', 'doc-1'] });
  });
  await waitFor(() => expect(editor).toHaveTextContent('Local draft'));
  await userEvent.type(screen.getByRole('textbox', { name: '页面标题' }), '!');
  await waitFor(() => expect(api.updates.at(-1)?.baseRevision).toBe(4));
});

it('retains dirty content and its draft when a refetch discovers an external revision', async () => {
  const api = new TestDocumentApi();
  const drafts = new MemoryDraftRepository();
  const { queryClient } = renderPage({ api, drafts, saveDelayMs: 60_000 });
  const title = await screen.findByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(title).toBeEnabled());
  await userEvent.type(title, ' local');
  api.document = documentSnapshot({ revision: 4, title: 'External title', content: localContent });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document', 'doc-1'] });
  });
  expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();
  expect(title).toHaveValue('Today local');
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Server content');
  expect((await drafts.get('doc-1'))?.title).toBe('Today local');
  expect(api.updates).toHaveLength(0);
});

it('retains saved local editing history and makes a recoverable copy on external revision', async () => {
  const api = new TestDocumentApi();
  const drafts = new MemoryDraftRepository();
  const { queryClient } = renderPage({ api, drafts });
  const title = await screen.findByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(title).toBeEnabled());
  await userEvent.type(title, ' local');
  await waitFor(() => expect(screen.getByLabelText('保存状态')).toHaveTextContent('已保存'));
  api.document = documentSnapshot({ revision: 40, title: 'External title', content: localContent });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document', 'doc-1'] });
  });
  expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();
  expect(title).toHaveValue('Today local');
  await waitFor(async () => expect((await drafts.get('doc-1'))?.title).toBe('Today local'));
});

it('updates the local conflict comparison after a delayed recovery draft becomes durable', async () => {
  const api = new TestDocumentApi();
  const drafts = new MemoryDraftRepository();
  const { queryClient } = renderPage({ api, drafts, saveDelayMs: 0 });
  const title = await screen.findByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(title).toBeEnabled());
  fireEvent.change(title, { target: { value: 'Saved local title' } });
  await waitFor(() => expect(screen.getByLabelText('保存状态')).toHaveTextContent('已保存'));
  const put = drafts.put.bind(drafts);
  const gate = deferred<void>();
  vi.spyOn(drafts, 'put').mockImplementationOnce(async draft => {
    await gate.promise;
    await put(draft);
  });
  api.document = documentSnapshot({ revision: 40, title: 'External title', content: localContent });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document', 'doc-1'] });
  });
  await screen.findByRole('dialog', { name: '保存冲突' });
  await act(async () => {
    gate.resolve();
  });
  await waitFor(() =>
    expect(screen.getByRole('region', { name: '本机与服务器版本对比' })).toHaveTextContent('Saved local title'),
  );
  await expect(drafts.get('doc-1')).resolves.toMatchObject({ title: 'Saved local title' });
});

it('does not replace an editor with an unfinished upload on external revision', async () => {
  const api = new TestDocumentApi();
  const { queryClient } = renderPage({
    api,
    drafts: new MemoryDraftRepository(),
    assetApi: { upload: () => new Promise(() => {}) },
  });
  await waitForEditorText('Server content');
  const picker = document.querySelector<HTMLInputElement>('input[data-asset-kind="image"]');
  await userEvent.upload(picker!, new File(['png'], 'pending.png', { type: 'image/png' }));
  api.document = documentSnapshot({ revision: 40, content: localContent });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document', 'doc-1'] });
  });
  expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Server content');
});

it('preserves a recovery draft when the server advances during the recovery prompt', async () => {
  const api = new TestDocumentApi();
  const drafts = createDraftStore();
  await seedDraft(drafts, { baseRevision: api.document.revision });
  const listDrafts = drafts.list.bind(drafts);
  vi.spyOn(drafts, 'list').mockImplementationOnce(async documentId => {
    await new Promise(resolve => setTimeout(resolve, 1_500));
    return listDrafts(documentId);
  });
  const { queryClient } = renderPage({ api, drafts });
  // Wait for IndexedDB recovery before introducing the newer server snapshot.
  const recovery = await screen.findByRole('dialog', { name: '发现本地草稿' }, { timeout: 5_000 });
  expect(within(recovery).getByRole('button', { name: '继续编辑本机草稿' })).toBeVisible();
  api.document = documentSnapshot({ revision: 40, content: documentWithText('remote', 'Newest content') });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document', 'doc-1'] });
  });
  expect(await screen.findByRole('dialog', { name: '草稿版本冲突' })).toBeVisible();
  expect((await drafts.get('doc-1'))?.content).toEqual(localContent);
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('Server content');
  expect(api.updates).toHaveLength(0);
});

it('keeps a newer server snapshot and local draft when an earlier save response arrives late', async () => {
  const api = new TestDocumentApi();
  const pending = deferred<{ revision: number; content: EditorDocument }>();
  const update = vi.spyOn(api, 'updateDocument').mockImplementation(() => pending.promise);
  const drafts = new MemoryDraftRepository();
  const { queryClient } = renderPage({ api, drafts });
  const title = await screen.findByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(title).toBeEnabled());
  fireEvent.change(title, { target: { value: 'Local title' } });
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  api.document = documentSnapshot({ revision: 40, title: 'External title', content: localContent });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document', 'doc-1'] });
  });
  expect(screen.queryByRole('dialog', { name: '保存冲突' })).not.toBeInTheDocument();
  await act(async () => pending.resolve({ revision: 2, content: serverContent }));
  expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();
  expect(queryClient.getQueryData<DocumentSnapshot>(['document', 'doc-1'])?.revision).toBe(40);
  expect(title).toHaveValue('Local title');
  await waitFor(async () => expect((await drafts.get('doc-1'))?.title).toBe('Local title'));
  expect(update).toHaveBeenCalledTimes(1);
});

it('retains the complete approval lock across a settings visit without mounting the assistant panel', async () => {
  const api = new TestDocumentApi();
  const drafts = new MemoryDraftRepository();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let session!: ReturnType<typeof useAgentSessionStore>;
  function Controls() {
    session = useAgentSessionStore();
    return null;
  }
  const view = (shown: boolean) => (
    <QueryClientProvider client={client}>
      <AgentProvider>
        <Controls />
        {shown ? <DocumentPage documentId="doc-1" api={api} drafts={drafts} /> : <p>Settings route</p>}
      </AgentProvider>
    </QueryClientProvider>
  );
  const rendered = render(view(true));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '页面标题' })).toBeEnabled());
  const application: AgentApplication = {
    conversationId: 'conversation',
    proposal: {
      id: 'proposal',
      runId: 'run',
      documentId: 'parent',
      digest: 'digest',
      status: 'executing',
      action: 'trash',
      baseRevision: 3,
      summary: 'affected subtree',
      preview: { affectedPages: [{ documentId: 'doc-1' }] },
      expiresAt: '',
    },
  };
  act(() => session.setApplication(application));
  expect(screen.getByRole('textbox', { name: '页面标题' })).toBeDisabled();
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'false');
  rendered.rerender(view(false));
  rendered.rerender(view(true));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '页面标题' })).toBeDisabled());
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'false');
  act(() => session.setApplication({ ...application, proposal: { ...application.proposal, status: 'conflict' } }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '页面标题' })).toBeEnabled());
});

it('keeps loading feedback active through the document fetch and local draft check, then releases it', async () => {
  const api = new TestDocumentApi();
  const response = deferred<DocumentSnapshot>();
  vi.spyOn(api, 'getDocument').mockReturnValue(response.promise);
  const drafts = new MemoryDraftRepository();
  const draft = deferred<DocumentDraft | undefined>();
  vi.spyOn(drafts, 'get').mockReturnValue(draft.promise);
  renderPage({ api, drafts });
  expect(await screen.findByText('正在加载文档…')).toBeInTheDocument();
  const slot = document.querySelector('.editor-slot')!;
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).not.toBeInTheDocument();
  expect(slot).toHaveAttribute('aria-busy', 'true');
  await act(async () => response.resolve(api.document));
  expect(await screen.findByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'false');
  expect(slot).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).not.toBeInTheDocument();
  await act(async () => draft.resolve(undefined));
  await waitFor(() => expect(slot).toHaveAttribute('aria-busy', 'false'));
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
  expect(screen.getByRole('group', { name: '编辑工具栏' })).toBeVisible();
  expect(screen.queryByText('正在加载文档…')).toBeNull();
});

it('opens in browse mode and enters edit only through the explicit toggle', async () => {
  const api = new TestDocumentApi();
  renderPage({ api, drafts: new MemoryDraftRepository(), initialViewMode: 'browse' });
  await screen.findByRole('heading', { name: 'Today' });
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(screen.queryByRole('textbox', { name: '页面标题' })).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '交给助手' })).not.toBeInTheDocument();
  expect(screen.getByRole('group', { name: '页面模式' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: '编辑' }));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Today');
  expect(editor).not.toHaveFocus();
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBe(editor);
  expect(screen.getByRole('group', { name: '页面模式' })).toBeVisible();
});

it('keeps content when toggling between edit and browse', async () => {
  const api = new TestDocumentApi();
  renderPage({ api, drafts: new MemoryDraftRepository(), initialViewMode: 'browse' });
  await screen.findByRole('heading', { name: 'Today' });
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });

  await userEvent.click(screen.getByRole('button', { name: '编辑' }));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  fireEvent.input(editor, { target: { textContent: 'Server content!' } });
  await waitFor(() => expect(api.updates.length).toBeGreaterThan(0));

  await userEvent.click(screen.getByRole('button', { name: '浏览' }));
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(editor.textContent).toContain('Server content!');

  await userEvent.click(screen.getByRole('button', { name: '编辑' }));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  expect(editor.textContent).toContain('Server content!');

  // The editor instance survives the round trip, so undo history is intact.
  const undoButton = screen.getByRole('button', { name: '撤销' });
  expect(undoButton).toBeEnabled();
  await userEvent.click(undoButton);
  expect(editor.textContent).not.toContain('Server content!');
});

it('blocks switching to browse while an upload is running and unlocks after it lands', async () => {
  const pendingUpload = deferred<AssetMetadata>();
  const assetApi: AssetApi = { upload: () => pendingUpload.promise };
  const api = new TestDocumentApi();
  renderPage({ api, drafts: new MemoryDraftRepository(), assetApi });
  await screen.findByRole('textbox', { name: '正文编辑器' });
  const picker = document.querySelector<HTMLInputElement>('input[data-asset-kind="image"]');
  expect(picker).not.toBeNull();
  await userEvent.upload(picker!, new File(['png'], 'pending.png', { type: 'image/png' }));
  expect(await screen.findByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
  const browseToggle = screen.getByRole('button', { name: '浏览' });
  expect(browseToggle).toHaveAttribute('aria-disabled', 'true');
  expect(browseToggle).toHaveAttribute('title', '有文件正在上传，完成或移除后才能切换模式。');

  await act(async () =>
    pendingUpload.resolve({
      id: '22222222-2222-4222-8222-222222222222',
      filename: 'pending.png',
      mimeType: 'image/png',
      size: 3,
      sha256: 'aa',
      createdAt: '2026-09-12T00:00:00.000Z',
    }),
  );
  await waitFor(() => expect(browseToggle).not.toHaveAttribute('aria-disabled'));
  await userEvent.click(browseToggle);
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(editor.querySelector('figure.asset-image')).not.toBeNull();
});

it('blocks switching to browse while editor composition is active', async () => {
  const api = new TestDocumentApi();
  renderPage({ api, drafts: new MemoryDraftRepository() });
  const editor = await screen.findByRole('textbox', { name: '正文编辑器' });
  editor.focus();
  fireEvent.compositionStart(editor);
  const browseToggle = screen.getByRole('button', { name: '浏览' });
  expect(browseToggle).toHaveAttribute('aria-disabled', 'true');
  fireEvent.compositionEnd(editor);
  await waitFor(() => expect(browseToggle).not.toHaveAttribute('aria-disabled'));
});

it('does not render the mode switch while loading or on error', async () => {
  const api = new TestDocumentApi();
  const pending = deferred<DocumentSnapshot>();
  vi.spyOn(api, 'getDocument').mockReturnValue(pending.promise);
  renderPage({ api, drafts: new MemoryDraftRepository(), initialViewMode: 'browse' });
  expect(await screen.findByText('正在加载文档…')).toBeVisible();
  expect(screen.queryByRole('group', { name: '页面模式' })).not.toBeInTheDocument();

  const failing = new TestDocumentApi();
  failing.getError = new DocumentNotFoundError();
  renderPage({ api: failing, drafts: new MemoryDraftRepository(), initialViewMode: 'browse' });
  expect(await screen.findByText('无法加载此文档。')).toBeVisible();
  expect(screen.queryByRole('group', { name: '页面模式' })).not.toBeInTheDocument();
});

it('keeps a late history restore receipt without recreating a cleared session cache or flash event', async () => {
  const api = new RevisionCheckingDocumentApi();
  const versionApi = new TestVersionApi();
  const gate = deferred<void>();
  versionApi.restoreWait = gate.promise;
  const { unmount, queryClient } = renderPage({ api, versionApi, drafts: new MemoryDraftRepository() });
  await waitForEditorText('Server content');
  await openPageDetails();
  await userEvent.click(screen.getByRole('tab', { name: '历史' }));
  await userEvent.click(await screen.findByRole('button', { name: /Historical title/ }));
  await userEvent.click(await screen.findByRole('button', { name: '恢复此版本' }));
  await userEvent.click(screen.getByRole('button', { name: '确认恢复' }));
  await waitFor(() => expect(versionApi.restores).toHaveLength(1));
  const feedback = vi.fn();
  window.addEventListener('dontskb:document-restored', feedback);
  try {
    unmount();
    queryClient.clear();
    await act(async () => {
      gate.resolve();
      await new Promise(resolve => setTimeout(resolve, 30));
    });
    expect(versionApi.restores).toHaveLength(1);
    expect(queryClient.getQueryData(['document', 'doc-1'])).toBeUndefined();
    expect(feedback).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:document-restored', feedback);
  }
});

it('copies the current editor snapshot and retries failed draft cleanup using its receipt', async () => {
  const api = new TestDocumentApi();
  api.conflictOnUpdate = true;
  const drafts = new MemoryDraftRepository();
  renderPage({ api, drafts, saveDelayMs: 0 });
  await waitForEditorText('Server content');
  const titleInput = screen.getByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(titleInput).toBeEnabled());
  await userEvent.clear(titleInput);
  await userEvent.type(titleInput, '本会话');
  await screen.findByRole('dialog', { name: '保存冲突' });
  await drafts.put({
    documentId: 'doc-1',
    draftRevision: 'foreign',
    baseRevision: 3,
    content: documentWithText('foreign', 'Other tab content'),
    title: '另一个标签页',
    updatedAt: Date.now(),
  });
  vi.spyOn(drafts, 'delete').mockRejectedValueOnce(new Error('cleanup failed'));
  await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));
  await screen.findByText('副本已创建，但打开或草稿清理未完成，请重试。');
  expect(api.creates).toHaveLength(1);
  expect(api.creates[0]?.title).toBe('本会话 副本');
  expect(extractPlainText(api.creates[0]!.content)).toBe('Server content');
  await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '保存冲突' })).not.toBeInTheDocument());
  expect(api.creates).toHaveLength(1);
  expect((await drafts.get('doc-1'))?.draftRevision).toBe('foreign');
});

it('binds copy retries to the selected recovery source after switching candidates', async () => {
  const api = new TestDocumentApi();
  const drafts = createDraftStore();
  for (const name of ['A', 'B'])
    await drafts.put({
      documentId: 'doc-1',
      sessionId: name,
      draftRevision: name,
      baseRevision: 1,
      title: name,
      content: documentWithText(name, `${name} body`),
      updatedAt: name === 'A' ? 1 : 2,
    });
  renderPage({ api, drafts });
  await screen.findByRole('dialog', { name: '草稿版本冲突' });
  vi.spyOn(drafts, 'delete').mockRejectedValueOnce(new Error('cleanup failed'));
  await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));
  await screen.findByText('副本已创建，但打开或草稿清理未完成，请重试。');
  await userEvent.selectOptions(screen.getByLabelText('待恢复的编辑会话'), 'B');
  await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '草稿版本冲突' })).not.toBeInTheDocument());
  expect(api.creates.map(input => input.title)).toEqual(['A 副本', 'B 副本']);
  expect((await drafts.list('doc-1')).map(draft => draft.draftRevision)).toEqual(['A']);
  expect(screen.getByRole('button', { name: '查看其他本机草稿（1）' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '查看其他本机草稿（1）' }));
  await screen.findByRole('dialog', { name: '草稿版本冲突' });
  await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '草稿版本冲突' })).not.toBeInTheDocument());
  expect(api.creates).toHaveLength(2);
  expect(await drafts.list('doc-1')).toEqual([]);
  expect(screen.queryByRole('button', { name: /查看其他本机草稿/ })).not.toBeInTheDocument();
});

it('creates a new copy for new edits after an earlier copy cleanup failed', async () => {
  const api = new TestDocumentApi();
  api.conflictOnUpdate = true;
  const drafts = new MemoryDraftRepository();
  renderPage({ api, drafts, saveDelayMs: 0 });
  await waitForEditorText('Server content');
  const titleInput = screen.getByRole('textbox', { name: '页面标题' });
  await waitFor(() => expect(titleInput).toBeEnabled());
  fireEvent.change(titleInput, { target: { value: 'A' } });
  await screen.findByRole('dialog', { name: '保存冲突' });
  vi.spyOn(drafts, 'delete').mockRejectedValueOnce(new Error('cleanup failed'));
  await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));
  await screen.findByText('副本已创建，但打开或草稿清理未完成，请重试。');
  await userEvent.click(screen.getByRole('button', { name: '稍后处理' }));
  fireEvent.change(titleInput, { target: { value: 'B' } });
  await waitFor(async () => expect((await drafts.get('doc-1'))?.title).toBe('B'));
  await userEvent.click(screen.getByRole('button', { name: '冲突' }));
  await userEvent.click(screen.getByRole('button', { name: '将本机修改另存为新页面' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '保存冲突' })).not.toBeInTheDocument());
  expect(api.creates.map(input => input.title)).toEqual(['A 副本', 'B 副本']);
});

it('removes an accepted server recovery from the remaining candidate count', async () => {
  const api = new TestDocumentApi();
  const drafts = createDraftStore();
  await drafts.put({
    documentId: 'doc-1',
    sessionId: 'A',
    draftRevision: 'A',
    baseRevision: 1,
    title: 'A',
    content: documentWithText('A', 'A body'),
    updatedAt: 1,
  });
  renderPage({ api, drafts });
  await screen.findByRole('dialog', { name: '草稿版本冲突' });
  await userEvent.click(screen.getByRole('button', { name: '放弃本机草稿，使用服务器版本' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '草稿版本冲突' })).not.toBeInTheDocument());
  expect(await drafts.list('doc-1')).toEqual([]);
  expect(screen.queryByRole('button', { name: /查看其他本机草稿/ })).not.toBeInTheDocument();
});
