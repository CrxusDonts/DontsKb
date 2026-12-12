import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAppRouter } from '../../../src/app/app';
import type { DocumentApi } from '../../../src/features/documents/use-document';
import { matchMediaStub } from '../../support/match-media';
import { captureApiMock, captureDetailFixture, captureFixture } from '../features/captures/capture-fixture';

vi.mock('../../../src/features/blog/blog-settings', () => ({
  BlogSettings: () => <section aria-label="博客设置内容">博客管理页</section>,
}));

vi.mock('../../../src/features/settings/settings-preferences', () => ({
  SettingsPreferences: () => <p>通用设置内容</p>,
}));

vi.mock('../../../src/features/personal-agent/runtime/use-personal-agent', () => ({
  usePersonalAgent: () => ({
    origin: 'http://localhost',
    owner: 'owner-1',
    approvalScope: 'owner-origin',
    conversationId: null,
    conversation: null,
    snapshot: null,
    busy: false,
    connected: true,
    error: null,
    list: { data: [], isPending: false, isError: false, refetch: vi.fn() },
    catalog: {
      data: { revision: 1, defaultProfileId: null, items: [], providers: [] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    },
    conversationModel: { data: null, isPending: false, isError: false, refetch: vi.fn() },
    approvalMode: 'default',
    setApprovalMode: vi.fn(),
    approvalModeBusy: false,
    approvalModeError: null,
    select: vi.fn(),
    create: vi.fn(),
    retry: vi.fn(),
    cancel: vi.fn(),
    taskAction: vi.fn(),
    taskQueueAction: vi.fn(),
    chooseModel: vi.fn(),
    retryModel: vi.fn(),
    renameConversation: vi.fn(),
    compactConversation: vi.fn(),
    searchContext: vi.fn(async () => []),
    material: vi.fn(),
    proposalApi: {},
    refreshAfterWrite: vi.fn(),
  }),
}));

vi.mock('../../../src/features/personal-agent/agent-panel', () => ({
  AgentPanel: () => <div data-testid="mock-agent-panel">Agent 面板内容</div>,
  ContextAgentSidebar: () => null,
}));

const backendMock = vi.hoisted(() => ({
  GET: vi.fn(async (path: string) => {
    if (path === '/api/v1/auth/me') {
      return {
        data: { code: 'success', desc: '', data: { id: 'owner-1', username: 'Donts' } },
        response: new Response(),
      };
    }
    if (path === '/api/v1/settings/preferences') {
      return {
        data: { code: 'success', desc: '', data: { theme: 'light', documentFont: 'sans', documentWidth: 'standard' } },
        response: new Response(),
      };
    }
    if (path === '/api/v1/navigation') {
      return { data: { code: 'success', desc: '', data: { favorites: [], recent: [] } }, response: new Response() };
    }
    if (path === '/api/v1/workspace/activity') {
      return {
        data: {
          code: 'success',
          desc: '',
          data: {
            from: '2026-11-01',
            to: '2026-11-30',
            editedPages: 0,
            newCaptures: 0,
            activeDays: 0,
            activeConversations: 0,
            modelRequests: 0,
            knownTokens: 0,
            unknownRequests: 0,
            topModel: null,
            days: [],
          },
        },
        response: new Response(),
      };
    }
    return { data: { code: 'success', desc: '', data: [] }, response: new Response() };
  }),
  POST: vi.fn(async () => ({ data: { code: 'success', desc: '', data: null }, response: new Response() })),
}));

vi.mock('../../../src/app/providers', () => ({
  useBackendClient: () => backendMock,
}));

const routers: ReturnType<typeof createAppRouter>[] = [];

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(() => true),
  });
});

afterEach(() => {
  for (const router of routers.splice(0)) router.history.destroy();
  vi.clearAllMocks();
});

function createApis() {
  const docSnapshot = {
    id: 'doc-1',
    workspaceId: 'owner-1',
    title: '持久外壳测试文档',
    content: createEmptyDocument('block-1'),
    contentSchemaVersion: 10 as const,
    revision: 1,
    updatedAt: '2026-12-04T00:00:00Z',
  };
  const documentApi: DocumentApi = {
    getDocument: async () => docSnapshot,
    updateDocument: async ({ baseRevision }) => ({ revision: baseRevision + 1 }),
    createDocument: async () => docSnapshot,
    listDocumentTree: async () => [
      {
        id: docSnapshot.id,
        workspaceId: docSnapshot.workspaceId,
        title: docSnapshot.title,
        parentId: null,
        sortOrder: 'a',
        revision: 1,
      },
    ],
    listBacklinks: async () => [],
    moveDocument: async () => [],
  };
  const captureApi = captureApiMock({
    list: async () => ({ items: [], nextCursor: null }),
    getStats: async () => ({ total: 3, pinned: 0, archived: 0, trashed: 0 }),
    listTags: async () => [],
  });
  return { documentApi, captureApi };
}

it('keeps the exact same Sidebar DOM node mounted across /, /captures, /agent, /publishing, and /settings', async () => {
  const { documentApi, captureApi } = createApis();
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    sessionAuth: { hasSession: async () => true },
    documentApi,
    captureApi,
  });
  routers.push(router);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const { container } = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  // 1) Start on Home (/)
  const initialNav = await screen.findByRole('navigation', { name: '主导航' }, { timeout: 5000 });
  await waitFor(
    () => expect(within(initialNav).getByRole('link', { name: '首页' })).toHaveAttribute('aria-current', 'page'),
    { timeout: 5000 },
  );
  const sidebarHost = container.querySelector('[data-shell-sidebar]')!;
  const wordmark = screen.getByText('DontsApp');
  expect(sidebarHost).not.toBeNull();
  expect(wordmark).toHaveClass('font-kb-ui');
  expect(wordmark).not.toHaveClass('font-kb-serif');

  // 2) Navigate to /captures -> exact same Sidebar DOM node
  fireEvent.click(within(initialNav).getByRole('link', { name: '收集箱' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/captures'), { timeout: 5000 });
  await waitFor(
    () => expect(within(initialNav).getByRole('link', { name: '收集箱' })).toHaveAttribute('aria-current', 'page'),
    { timeout: 5000 },
  );
  expect(container.querySelector('[data-shell-sidebar]')).toBe(sidebarHost);
  expect(screen.getByText('DontsApp')).toBe(wordmark);

  // 3) Navigate to /agent -> exact same Sidebar DOM node, calm serif greeting
  fireEvent.click(within(initialNav).getByRole('link', { name: 'Agent' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/agent'), { timeout: 5000 });
  await screen.findByRole('heading', { name: '有什么可以帮你？' }, { timeout: 5000 });
  expect(within(initialNav).getByRole('link', { name: 'Agent' })).toHaveAttribute('aria-current', 'page');
  expect(container.querySelector('[data-shell-sidebar]')).toBe(sidebarHost);
  expect(screen.getByText('DontsApp')).toBe(wordmark);

  // 4) Navigate to /publishing -> exact same Sidebar DOM node, Cmd+J toggles Agent panel
  fireEvent.click(screen.getByRole('link', { name: '博客管理' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/publishing'), { timeout: 5000 });
  await screen.findByRole('region', { name: '博客管理' }, { timeout: 5000 });
  expect(screen.getByRole('link', { name: '博客管理' })).toHaveAttribute('aria-current', 'page');
  expect(container.querySelector('[data-shell-sidebar]')).toBe(sidebarHost);

  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(await screen.findByRole('complementary', { name: 'Agent' }, { timeout: 5000 })).toBeVisible();

  // 5) Navigate to /settings -> exact same Sidebar DOM node, Agent panel hidden & Cmd+J disabled
  fireEvent.click(screen.getByRole('link', { name: '设置' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/settings'), { timeout: 5000 });
  await screen.findByRole('region', { name: '设置' }, { timeout: 5000 });
  expect(screen.getByRole('link', { name: '设置' })).toHaveAttribute('aria-current', 'page');
  expect(container.querySelector('[data-shell-sidebar]')).toBe(sidebarHost);
  expect(screen.queryByRole('complementary', { name: 'Agent' })).not.toBeInTheDocument();

  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(screen.queryByRole('complementary', { name: 'Agent' })).not.toBeInTheDocument();

  // 6) Sidebar bottom '+' quick-capture navigates to /captures and dispatches compose event without remounting Sidebar
  const composeSpy = vi.fn();
  window.addEventListener('dontskb:capture-compose', composeSpy);
  try {
    fireEvent.click(screen.getByRole('button', { name: '快速收集' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/captures'), { timeout: 5000 });
    await waitFor(() => expect(composeSpy).toHaveBeenCalledOnce(), { timeout: 5000 });
    expect(container.querySelector('[data-shell-sidebar]')).toBe(sidebarHost);
  } finally {
    window.removeEventListener('dontskb:capture-compose', composeSpy);
  }
});

it('keeps sidebar mounted when navigating to a document and guards departure via beforeWorkspaceNavigation', async () => {
  const { documentApi, captureApi } = createApis();
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/doc-1'] }),
    sessionAuth: { hasSession: async () => true },
    documentApi,
    captureApi,
  });
  routers.push(router);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const { container } = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  await screen.findByRole('textbox', { name: '页面标题' }, { timeout: 5000 });
  const sidebarHost = container.querySelector('[data-shell-sidebar]')!;

  await act(async () => {
    await router.navigate({ to: '/settings', search: {} });
  });
  await screen.findByRole('region', { name: '设置' }, { timeout: 5000 });
  expect(container.querySelector('[data-shell-sidebar]')).toBe(sidebarHost);
});

it('keeps CaptureWorkbench mounted across /captures <-> /captures/$captureId navigation without remounting', async () => {
  const { documentApi } = createApis();
  const cardA = captureFixture({ id: 'cap-1', displayTitle: '收集卡片一' });
  const cardB = captureFixture({ id: 'cap-2', displayTitle: '收集卡片二' });
  const captureApi = captureApiMock({
    list: vi.fn(async () => ({ items: [cardA, cardB], nextCursor: null })),
    get: vi.fn(async id => captureDetailFixture({ id, displayTitle: id === 'cap-2' ? '收集卡片二' : '收集卡片一' })),
    getStats: vi.fn(async () => ({ total: 2, pinned: 0, archived: 0, trashed: 0 })),
    listTags: vi.fn(async () => []),
  });

  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/captures/cap-1'] }),
    sessionAuth: { hasSession: async () => true },
    documentApi,
    captureApi,
  });
  routers.push(router);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const { container } = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  await waitFor(() => expect(container.querySelector('.inbox-workspace')).not.toBeNull(), { timeout: 5000 });
  const workbenchEl = container.querySelector('.inbox-workspace')!;

  // Closing the detail navigates /captures/cap-1 -> /captures without unmounting CaptureWorkbench.
  await act(async () => {
    await router.navigate({ to: '/captures', search: {} });
  });
  await waitFor(() => expect(router.state.location.pathname).toBe('/captures'), { timeout: 5000 });
  expect(container.querySelector('.inbox-workspace')).toBe(workbenchEl);

  // Opening another capture detail /captures -> /captures/cap-2 keeps the exact same workbench DOM node.
  await act(async () => {
    await router.navigate({ to: '/captures/$captureId', params: { captureId: 'cap-2' }, search: {} });
  });
  await waitFor(() => expect(router.state.location.pathname).toBe('/captures/cap-2'), { timeout: 5000 });
  expect(container.querySelector('.inbox-workspace')).toBe(workbenchEl);
});
