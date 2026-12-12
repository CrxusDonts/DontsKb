import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentTagsApi } from '../../../../src/features/documents/tags/use-document-tags';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import type {
  DocumentSearchApi,
  DocumentSearchPage,
  DocumentSearchResult,
} from '../../../../src/features/search/use-document-search';
import { CommandPalette, type PaletteCommand } from '../../../../src/features/shell/command-palette';
import { startOfUpdatedRange } from '../../../../src/features/shell/command-palette-panels';
import { useShellShortcuts } from '../../../../src/features/shell/use-shell-shortcuts';
import { deferred } from '../../../support/deferred';

const navigation = vi.hoisted(() => ({
  recent: [] as { documentId: string; title: string; updatedAt: string; previewText?: string }[],
  isLoading: false,
  error: null as Error | null,
  retry: vi.fn(),
}));
vi.mock('../../../../src/features/navigation/use-document-navigation', () => ({
  useDocumentNavigation: () => navigation,
}));

function result(overrides: Partial<DocumentSearchResult> = {}): DocumentSearchResult {
  return {
    type: 'document',
    documentId: 'document-1',
    title: 'Architecture notes',
    snippet: 'A quiet Architecture context for the workspace.',
    sourceBlockId: 'architecture-block',
    matchedBy: 'body',
    score: 8,
    updatedAt: '2026-09-05T00:00:00.000Z',
    ...overrides,
  };
}

function Harness({
  api,
  onOpenDocument = () => undefined,
  onOpenCapture,
  initialQuery = '',
  initiallyOpen = false,
  sibling,
  documentApi,
  tagsApi,
  workspaceId,
  commands = [],
}: {
  api: DocumentSearchApi;
  commands?: PaletteCommand[];
  documentApi?: DocumentApi;
  tagsApi?: DocumentTagsApi;
  workspaceId?: string;
  onOpenCapture?: (captureId: string) => void;
  onOpenDocument?: (documentId: string, blockId?: string) => void | Promise<void>;
  initialQuery?: string;
  initiallyOpen?: boolean;
  sibling?: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [query, setQuery] = useState(initialQuery);
  useShellShortcuts({ onCommandPalette: () => setOpen(true) });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        打开搜索
      </button>
      <textarea aria-label="正文编辑器" />
      {sibling}
      <CommandPalette
        open={open}
        query={query}
        searchApi={api}
        commands={commands}
        documentApi={documentApi}
        tagsApi={tagsApi}
        workspaceId={workspaceId}
        onQueryChange={setQuery}
        onOpenChange={setOpen}
        onOpenCapture={onOpenCapture}
        onOpenDocument={onOpenDocument}
      />
    </>
  );
}

function renderDialog(props: Parameters<typeof Harness>[0]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <Harness {...props} />
      </QueryClientProvider>,
    ),
  };
}

async function advance(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

afterEach(() => {
  navigation.error = null;
  navigation.recent = [];
  navigation.retry.mockClear();
  vi.useRealTimers();
});

describe('CommandPalette', () => {
  it('uses only visible ancestors for both search result hints and the preview path', async () => {
    renderDialog({
      initiallyOpen: true,
      initialQuery: 'notes',
      workspaceId: 'home',
      api: { searchDocuments: async () => ({ items: [result()], nextCursor: null }) },
      documentApi: {
        listDocumentTree: async () => [
          { id: 'other', ownerId: 'away', title: 'Other space', parentId: null, sortOrder: 'a' },
          { id: 'parent', ownerId: 'home', title: 'Local folder', parentId: 'other', sortOrder: 'b' },
          { id: 'document-1', title: 'Architecture notes', parentId: 'parent', sortOrder: 'c' },
        ],
        getDocument: vi.fn().mockRejectedValue(new Error('No preview')),
        createDocument: vi.fn(),
        updateDocument: vi.fn(),
        moveDocument: vi.fn(),
        listBacklinks: vi.fn(),
      },
      tagsApi: { listWorkspaceTags: async () => [], listDocumentTags: vi.fn(), replaceDocumentTags: vi.fn() },
    });
    const option = await screen.findByRole('option', { name: /Architecture notes/ });
    await waitFor(() => expect(option).toHaveTextContent('Local folder'));
    expect(screen.getByLabelText('结果预览')).toHaveTextContent('Local folder');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Other space');
  });

  it('removes the old list and preview as soon as the query changes', async () => {
    vi.useFakeTimers();
    const pending = deferred<DocumentSearchPage>();
    const onOpenDocument = vi.fn();
    renderDialog({
      initiallyOpen: true,
      initialQuery: 'alpha',
      onOpenDocument,
      api: {
        searchDocuments: async query => (query === 'alpha' ? { items: [result()], nextCursor: null } : pending.promise),
      },
    });
    await advance(200);
    await advance(0);
    const input = screen.getByRole('combobox', { name: '搜索页面、卡片或命令' });
    fireEvent.change(input, { target: { value: 'beta' } });
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('正在搜索');
    expect(screen.getByLabelText('结果预览')).not.toHaveTextContent('Architecture notes');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onOpenDocument).not.toHaveBeenCalled();
    await advance(200);
    await act(async () => {
      pending.resolve({ items: [result()], nextCursor: null });
      await pending.promise;
    });
    await advance(0);
    expect(screen.getByRole('option')).toHaveAttribute('aria-disabled', 'false');
  });

  it('opens with Cmd/Ctrl+K, focuses the named combobox, and restores focus on Escape', async () => {
    const api: DocumentSearchApi = {
      searchDocuments: async () => ({ items: [], nextCursor: null }),
    };
    renderDialog({ api });
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    editor.focus();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog', { name: '命令面板' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument();
    expect(editor).toHaveFocus();

    fireEvent.keyDown(window, { key: 'K', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: '命令面板' })).toBeVisible();
  });

  it('keeps focus inside the modal and offers a pointer-accessible close control', async () => {
    const user = userEvent.setup();
    const api: DocumentSearchApi = {
      searchDocuments: async () => ({ items: [], nextCursor: null }),
    };
    renderDialog({ api, initiallyOpen: true });

    const close = screen.getByRole('button', { name: '关闭' });
    const dialog = screen.getByRole('dialog', { name: '命令面板' });
    expect(screen.getByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
    for (let index = 0; index < 10; index++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.click(close);
    expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument();
  });

  it('moves through results with Arrow keys and opens the selected source block with Enter', async () => {
    const onOpenDocument = vi.fn();
    const api: DocumentSearchApi = {
      searchDocuments: async () => ({ items: [result()], nextCursor: null }),
    };
    const user = userEvent.setup();
    renderDialog({ api, initiallyOpen: true, initialQuery: 'architecture', onOpenDocument });

    expect(screen.getByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
    expect(await screen.findByRole('option', { name: /Architecture notes/ })).toBeVisible();

    await user.keyboard('{ArrowDown}{Enter}');

    expect(onOpenDocument).toHaveBeenCalledWith('document-1', 'architecture-block');
    expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument();
  });

  it('keeps unavailable selected pages and tags explicit instead of showing all', async () => {
    const user = userEvent.setup();
    const item = {
      id: 'page-a',
      workspaceId: 'workspace',
      title: 'Selected page',
      parentId: null,
      sortOrder: 'a',
      revision: 1,
    };
    const unexpectedWrite = async (): Promise<never> => {
      throw new Error('Search must not edit documents.');
    };
    const documentApi: DocumentApi = {
      listDocumentTree: async () => [item],
      getDocument: unexpectedWrite,
      createDocument: unexpectedWrite,
      updateDocument: unexpectedWrite,
      moveDocument: unexpectedWrite,
      listBacklinks: async () => [],
    };
    const tagsApi: DocumentTagsApi = {
      listWorkspaceTags: async () => [{ name: 'API', normalizedName: 'api' }],
      listDocumentTags: async () => [],
      replaceDocumentTags: unexpectedWrite,
    };
    const rendered = renderDialog({
      api: { searchDocuments: async () => ({ items: [], nextCursor: null }) },
      documentApi,
      tagsApi,
      workspaceId: 'workspace',
      initiallyOpen: true,
    });
    await user.click(screen.getByRole('radio', { name: '页面' }));
    await user.click(screen.getByRole('button', { name: '筛选' }));
    await user.click(screen.getByLabelText('筛选页面子树'));
    await user.click(await screen.findByRole('option', { name: 'Selected page（含子页面）' }));
    await user.click(screen.getByLabelText('筛选标签'));
    await user.click(screen.getByRole('option', { name: 'API' }));
    act(() => {
      rendered.queryClient.setQueryData(['document-tree'], []);
      rendered.queryClient.setQueryData(['workspace-tags', ''], []);
    });
    expect(await screen.findByRole('combobox', { name: '筛选页面子树' })).toHaveValue('所选页面已不可用');
    expect(screen.getByLabelText('筛选标签')).toHaveTextContent('所选标签已不可用（api）');
    expect(screen.getByLabelText('筛选页面子树')).toHaveValue('所选页面已不可用');
    expect(screen.getByLabelText('筛选标签')).toHaveTextContent('所选标签已不可用（api）');
  });

  it('shows failed recent visits with a retry instead of an empty history', async () => {
    navigation.error = new Error('Unavailable');
    const user = userEvent.setup();
    renderDialog({ api: { searchDocuments: async () => ({ items: [], nextCursor: null }) }, initiallyOpen: true });
    expect(screen.getByRole('alert')).toHaveTextContent('最近访问暂时不可用');
    expect(screen.queryByText(/暂无最近访问页面/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重试最近访问' }));
    expect(navigation.retry).toHaveBeenCalledOnce();
    navigation.error = null;
  });

  it('retains the update filter when closed and reopened and includes it in requests', async () => {
    const user = userEvent.setup();
    const searchDocuments = vi.fn(async () => ({ items: [], nextCursor: null }));
    renderDialog({ api: { searchDocuments }, initiallyOpen: true, initialQuery: 'notes' });
    await user.click(screen.getByRole('radio', { name: '页面' }));
    await user.click(screen.getByRole('button', { name: '筛选' }));
    await user.click(screen.getByRole('combobox', { name: '筛选更新时间' }));
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);
    await user.click(screen.getByRole('option', { name: '最近 7 天' }));
    await waitFor(() =>
      expect(searchDocuments).toHaveBeenLastCalledWith('notes', null, expect.any(AbortSignal), {
        scope: 'documents',
        updatedAfter: start.toISOString(),
      }),
    );
    await user.keyboard('{Escape}{Escape}');
    await user.keyboard('{Control>}k{/Control}');
    await user.click(screen.getByRole('button', { name: /筛选/ }));
    expect(screen.getByRole('combobox', { name: '筛选更新时间' })).toHaveTextContent('最近 7 天');
    await user.click(screen.getByRole('button', { name: '清除筛选' }));
    expect(screen.getByRole('combobox', { name: '筛选更新时间' })).toHaveTextContent('全部时间');
  });

  it('scrolls the active keyboard option into view', async () => {
    const user = userEvent.setup();
    const api: DocumentSearchApi = {
      searchDocuments: async () => ({
        items: [result(), result({ documentId: 'document-2', title: 'Architecture decisions' })],
        nextCursor: null,
      }),
    };
    renderDialog({ api, initiallyOpen: true, initialQuery: 'architecture' });
    const options = await screen.findAllByRole('option');
    const scrollIntoView = vi.fn();
    for (const option of options) {
      Object.defineProperty(option, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    }

    await user.keyboard('{ArrowDown}');

    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' });
  });

  it('shows loading, keeps sibling editing responsive, and distinguishes an empty page', async () => {
    const pending = deferred<DocumentSearchPage>();
    const searchDocuments = vi.fn(() => pending.promise);
    const api: DocumentSearchApi = { searchDocuments };
    renderDialog({ api, initiallyOpen: true, initialQuery: 'missing' });

    expect(screen.getByRole('status')).toHaveTextContent('正在搜索');
    await waitFor(() => expect(searchDocuments).toHaveBeenCalledTimes(1));
    const editor = screen.getByRole('textbox', { name: '正文编辑器', hidden: true });
    expect(editor).toBeEnabled();
    expect(editor).toHaveValue('');

    await act(async () => {
      pending.resolve({ items: [], nextCursor: null });
      await pending.promise;
    });
    expect(await screen.findByText('没有找到相关内容')).toBeVisible();
  });

  it('renders a retryable error and loads a successful retry', async () => {
    const searchDocuments = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [result()], nextCursor: null });
    const user = userEvent.setup();
    renderDialog({
      api: { searchDocuments },
      initiallyOpen: true,
      initialQuery: 'architecture',
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('搜索失败 · 重试');

    await user.click(screen.getByRole('option', { name: '搜索失败 · 重试' }));
    expect(await screen.findByRole('option', { name: /Architecture notes/ })).toBeVisible();
    expect(screen.getByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
    expect(searchDocuments).toHaveBeenCalledTimes(2);
  });

  it('shows match context as escaped text and loads more deduplicated results', async () => {
    const first = result({ title: 'Architecture <script>', documentId: 'document-1' });
    const duplicate = result({ title: 'Duplicate', documentId: 'document-1' });
    const second = result({ title: 'Architecture decisions', documentId: 'document-2' });
    const api: DocumentSearchApi = {
      searchDocuments: async (_query, cursor) =>
        cursor === null ? { items: [first], nextCursor: 'cursor-2' } : { items: [duplicate, second], nextCursor: null },
    };
    const user = userEvent.setup();
    renderDialog({
      api,
      initiallyOpen: true,
      initialQuery: 'architecture',
    });

    expect(await screen.findByText('正文')).toBeVisible();
    expect(within(screen.getByRole('listbox')).getAllByText(/Architecture/i, { selector: 'mark' })).toHaveLength(2);
    expect(within(screen.getByRole('complementary')).getByText('Architecture', { selector: 'mark' })).toBeVisible();
    expect(document.querySelector('[role=dialog] script')).toBeNull();
    expect(document.querySelector('[data-search-snippet]')).toHaveTextContent(
      'A quiet Architecture context for the workspace.',
    );

    await user.click(screen.getByRole('option', { name: '加载更多结果' }));
    expect(await screen.findByRole('option', { name: /Architecture decisions/ })).toBeVisible();
    expect(screen.getByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
    expect(within(screen.getByRole('listbox', { name: '搜索结果' })).getAllByRole('option')).toHaveLength(2);
    expect(screen.queryByRole('option', { name: '加载更多结果' })).not.toBeInTheDocument();
  });

  it('does not search or choose a result while an IME composition is active', async () => {
    vi.useFakeTimers();
    const onOpenDocument = vi.fn();
    const searchDocuments = vi.fn(async () => ({ items: [result()], nextCursor: null }));
    renderDialog({
      api: { searchDocuments },
      initiallyOpen: true,
      onOpenDocument,
    });
    const input = screen.getByRole('combobox', { name: '搜索页面、卡片或命令' });

    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: '架构' } });
    await advance(500);
    fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(searchDocuments).not.toHaveBeenCalled();
    expect(onOpenDocument).not.toHaveBeenCalled();

    fireEvent.compositionEnd(input, { data: '架构' });
    await advance(200);
    await advance(0);
    expect(searchDocuments).toHaveBeenCalledWith('架构', null, expect.any(AbortSignal), { scope: 'all' });
    expect(screen.getByRole('option', { name: /Architecture notes/ })).toBeVisible();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onOpenDocument).not.toHaveBeenCalled();

    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onOpenDocument).not.toHaveBeenCalled();
  });
});

it('switches scopes, labels capture results and opens the capture detail callback', async () => {
  const onOpenCapture = vi.fn();
  const searchDocuments = vi.fn(async () => ({
    items: [
      {
        type: 'capture' as const,
        captureId: 'capture-1',
        kind: 'link' as const,
        title: '收藏搜索',
        snippet: '检索来源',
        sourceUrl: 'https://example.test',
        matchedBy: 'raw' as const,
        score: 200,
        updatedAt: '2026-09-05T00:00:00Z',
      },
    ],
    nextCursor: null,
  }));
  renderDialog({ api: { searchDocuments }, initiallyOpen: true, initialQuery: '搜索', onOpenCapture });
  expect(await screen.findByText('来源')).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: '卡片' }));
  await waitFor(() =>
    expect(searchDocuments).toHaveBeenLastCalledWith('搜索', null, expect.any(AbortSignal), { scope: 'captures' }),
  );
  const option = await screen.findByRole('option', { name: /收藏搜索/ });
  await waitFor(() => expect(option).toHaveAttribute('aria-disabled', 'false'));
  fireEvent.click(option);
  expect(onOpenCapture).toHaveBeenCalledWith('capture-1');
});

it('keeps blank-query recent documents within document scopes only', async () => {
  navigation.recent = [{ documentId: 'recent-1', title: '最近页面', updatedAt: '2026-09-05T00:00:00Z' }];
  try {
    const searchDocuments = vi.fn(async () => ({ items: [], nextCursor: null }));
    renderDialog({ api: { searchDocuments }, initiallyOpen: true });
    fireEvent.click(screen.getByRole('radio', { name: '卡片' }));
    expect(screen.queryByRole('option', { name: /最近页面/ })).not.toBeInTheDocument();
    expect(screen.getByText('输入关键词搜索卡片')).toBeVisible();
    expect(searchDocuments).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: /^页面$/ }));
    expect(screen.getByRole('option', { name: /最近页面/ })).toBeVisible();
  } finally {
    navigation.recent = [];
  }
});

it('uses a document search snippet as an unnamed display title without changing the returned title', async () => {
  const page = result({ title: '未命名页面', snippet: '首段可识别的正文', matchedBy: 'body' });
  renderDialog({
    api: { searchDocuments: async () => ({ items: [page], nextCursor: null }) },
    initiallyOpen: true,
    initialQuery: '正文',
  });
  const option = await screen.findByRole('option');
  expect(option.querySelector('[data-search-title]')).toHaveTextContent('首段可识别的正文');
  expect(option).toHaveTextContent('未命名');
  expect(page.title).toBe('未命名页面');
});

it('groups recent visits without repeating the recent label on every result', async () => {
  navigation.recent = [
    { documentId: 'one', title: '一', updatedAt: '2026-10-06' },
    { documentId: 'two', title: '二', updatedAt: '2026-10-06' },
  ];
  renderDialog({ api: { searchDocuments: async () => ({ items: [], nextCursor: null }) }, initiallyOpen: true });
  await screen.findAllByRole('option');
  expect(screen.getAllByText(/最近访问/)).toHaveLength(1);
});

it('uses public recent previews before any document content has been cached', async () => {
  navigation.recent = [
    { documentId: 'cold', title: '未命名页面', previewText: '公开首句。剩余正文。', updatedAt: '2026-10-06' },
  ];
  renderDialog({ api: { searchDocuments: async () => ({ items: [], nextCursor: null }) }, initiallyOpen: true });
  const option = await screen.findByRole('option');
  expect(option.querySelector('[data-search-title]')).toHaveTextContent('公开首句。');
  expect(navigation.recent[0]?.title).toBe('未命名页面');
});

it('shows at most six recent visits alongside commands and executes the guarded navigation', async () => {
  navigation.recent = Array.from({ length: 8 }, (_, index) => ({
    documentId: String(index),
    title: `最近 ${index}`,
    updatedAt: '2026-11-08',
  }));
  const guard = vi.fn();
  const changeTheme = vi.fn();
  renderDialog({
    api: { searchDocuments: async () => ({ items: [], nextCursor: null }) },
    initiallyOpen: true,
    commands: [
      { id: 'captures', label: '收集箱', group: '前往', run: guard },
      { id: 'dark', label: '暗色', group: '外观', run: changeTheme },
    ],
  });
  expect(screen.getAllByRole('option')).toHaveLength(8);
  await userEvent.click(screen.getByRole('option', { name: '收集箱' }));
  expect(guard).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole('button', { name: '打开搜索' }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '暗色' } });
  await userEvent.click(screen.getByRole('option', { name: '暗色' }));
  expect(changeTheme).toHaveBeenCalledOnce();
});

it('combines tag, subtree and date filters and clears page-only filters for captures', async () => {
  const user = userEvent.setup();
  const searchDocuments = vi.fn(async () => ({ items: [], nextCursor: null }));
  const rejectWrite = async (): Promise<never> => {
    throw new Error('Unexpected write');
  };
  renderDialog({
    initiallyOpen: true,
    initialQuery: 'notes',
    workspaceId: 'workspace',
    api: { searchDocuments },
    documentApi: {
      listDocumentTree: async () => [
        { id: 'parent', title: 'Parent', parentId: null, sortOrder: 'a', revision: 1, workspaceId: 'workspace' },
      ],
      getDocument: rejectWrite,
      createDocument: rejectWrite,
      updateDocument: rejectWrite,
      moveDocument: rejectWrite,
      listBacklinks: async () => [],
    },
    tagsApi: {
      listWorkspaceTags: async () => [{ name: 'all-tags', normalizedName: 'all-tags' }],
      listDocumentTags: async () => [],
      replaceDocumentTags: rejectWrite,
    },
  });
  await user.click(screen.getByRole('radio', { name: '页面' }));
  await user.click(screen.getByRole('button', { name: '筛选' }));
  await user.click(screen.getByLabelText('筛选标签'));
  await user.click(await screen.findByRole('option', { name: 'all-tags' }));
  await user.click(screen.getByLabelText('筛选页面子树'));
  await user.click(await screen.findByRole('option', { name: 'Parent（含子页面）' }));
  await user.click(screen.getByLabelText('筛选更新时间'));
  await user.click(screen.getByRole('option', { name: '最近 30 天' }));
  await waitFor(() =>
    expect(searchDocuments).toHaveBeenLastCalledWith('notes', null, expect.any(AbortSignal), {
      scope: 'documents',
      tag: 'all-tags',
      rootDocumentId: 'parent',
      updatedAfter: expect.any(String),
    }),
  );
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: '筛选3' })).toBeVisible();
  await user.click(screen.getByRole('radio', { name: '全部' }));
  await waitFor(() =>
    expect(searchDocuments).toHaveBeenLastCalledWith('notes', null, expect.any(AbortSignal), {
      scope: 'all',
      updatedAfter: expect.any(String),
    }),
  );
  expect(screen.getByRole('button', { name: '筛选1' })).toBeVisible();
  await user.click(screen.getByRole('radio', { name: '卡片' }));
  await waitFor(() =>
    expect(searchDocuments).toHaveBeenLastCalledWith('notes', null, expect.any(AbortSignal), {
      scope: 'captures',
      updatedAfter: expect.any(String),
    }),
  );
});

it('includes today when a local date range crosses a month boundary', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2024, 2, 3, 11, 30));
    expect(startOfUpdatedRange(7)).toBe(new Date(2024, 1, 26).toISOString());
    expect(startOfUpdatedRange(30)).toBe(new Date(2024, 1, 3).toISOString());
  } finally {
    vi.useRealTimers();
  }
});

it('widens a filtered empty search without discarding the query', async () => {
  const searchDocuments = vi.fn(async () => ({ items: [], nextCursor: null }));
  const user = userEvent.setup();
  renderDialog({ initiallyOpen: true, initialQuery: '读书笔记', api: { searchDocuments } });
  await user.click(screen.getByRole('radio', { name: '卡片' }));
  await user.click(await screen.findByRole('option', { name: '在全部内容中搜索' }));
  await waitFor(() =>
    expect(searchDocuments).toHaveBeenLastCalledWith('读书笔记', null, expect.any(AbortSignal), { scope: 'all' }),
  );
  expect(screen.getByRole('combobox')).toHaveFocus();
  expect(screen.queryByRole('option', { name: '在全部内容中搜索' })).toBeNull();
});

it('keeps server-ranked results that do not literally contain the query and loads more with Enter', async () => {
  const searchDocuments = vi.fn(async (_query: string, cursor: string | null) =>
    cursor === null
      ? { items: [result({ title: 'Related page', snippet: 'Semantic match' })], nextCursor: 'next' }
      : { items: [result({ documentId: 'second', title: 'Second match' })], nextCursor: null },
  );
  renderDialog({ initiallyOpen: true, initialQuery: '架构', api: { searchDocuments } });
  expect(await screen.findByRole('option', { name: /Related page/ })).toBeVisible();
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(await screen.findByRole('option', { name: /Second match/ })).toBeVisible();
  expect(searchDocuments).toHaveBeenLastCalledWith('架构', 'next', expect.any(AbortSignal), { scope: 'all' });
});

it('keeps the palette open when Escape cancels IME composition or reports keyCode 229', async () => {
  renderDialog({ initiallyOpen: true, api: { searchDocuments: async () => ({ items: [], nextCursor: null }) } });
  const input = screen.getByRole('combobox', { name: '搜索页面、卡片或命令' });
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
  expect(screen.getByRole('dialog', { name: '命令面板' })).toBeVisible();
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 });
  expect(screen.getByRole('dialog', { name: '命令面板' })).toBeVisible();
});

it('shows a live preview pane and quick-creates a page when no exact title matches', async () => {
  const onCreatePageWithTitle = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(['document', 'document-1'], {
    id: 'document-1',
    title: 'Architecture notes',
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '来自缓存的实时预览正文摘要。' }] }],
    },
    contentSchemaVersion: 10,
    revision: 1,
    updatedAt: '2026-11-20T09:00:00.000Z',
  });
  const onOpenChange = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <CommandPalette
        open
        query="新想法"
        onQueryChange={vi.fn()}
        onOpenChange={onOpenChange}
        onOpenDocument={vi.fn()}
        onCreatePageWithTitle={onCreatePageWithTitle}
        searchApi={{
          searchDocuments: async () => ({
            items: [result({ matchedBy: 'title', sourceBlockId: null })],
            nextCursor: null,
          }),
        }}
        commands={[]}
      />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('option', { name: /Architecture notes/ })).toBeVisible();
  const preview = screen.getByRole('complementary', { name: '结果预览' });
  expect(preview).toHaveTextContent('来自缓存的实时预览正文摘要。');

  const createButton = screen.getByRole('button', { name: '新建页面「新想法」' });
  expect(createButton).toBeVisible();
  await userEvent.click(createButton);
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it('normalizes updatedAfter search filters to local start-of-day ISO timestamps', async () => {
  const user = userEvent.setup();
  const searchDocuments = vi.fn(
    async (
      _query: string,
      _cursor: string | null,
      _signal?: AbortSignal,
      _filters?: { scope?: string; updatedAfter?: string },
    ) => ({ items: [result()], nextCursor: null }),
  );
  renderDialog({ initiallyOpen: true, initialQuery: 'notes', api: { searchDocuments } });
  await screen.findByRole('option', { name: /Architecture notes/ });

  await user.click(screen.getByRole('radio', { name: '页面' }));
  await user.click(screen.getByRole('button', { name: '筛选' }));
  await user.click(screen.getByRole('combobox', { name: '筛选更新时间' }));
  await user.click(screen.getByRole('option', { name: '最近 7 天' }));

  await waitFor(() =>
    expect(searchDocuments).toHaveBeenLastCalledWith('notes', null, expect.any(AbortSignal), {
      scope: 'documents',
      updatedAfter: expect.any(String),
    }),
  );
  const filters = searchDocuments.mock.lastCall?.[3];
  const parsed = new Date(filters?.updatedAfter ?? '');
  expect(Number.isNaN(parsed.getTime())).toBe(false);
  expect([parsed.getHours(), parsed.getMinutes(), parsed.getSeconds(), parsed.getMilliseconds()]).toEqual([0, 0, 0, 0]);
});
