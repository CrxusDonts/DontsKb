import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import type { DocumentTagsApi } from '../../../../src/features/documents/use-document-tags';

import { SearchDialog } from '../../../../src/features/search/search-dialog';
import type {
  DocumentSearchApi,
  DocumentSearchPage,
  DocumentSearchResult,
} from '../../../../src/features/search/use-document-search';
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
}: {
  api: DocumentSearchApi;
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
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        打开搜索
      </button>
      <textarea aria-label="正文编辑器" />
      {sibling}
      <SearchDialog
        open={open}
        query={query}
        api={api}
        documentApi={documentApi}
        tagsApi={tagsApi}
        workspaceId={workspaceId}
        onOpen={() => setOpen(true)}
        onQueryChange={setQuery}
        onClose={() => {
          setOpen(false);
          setQuery('');
        }}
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
  navigation.retry.mockClear();
  vi.useRealTimers();
});

describe('SearchDialog', () => {
  it('keeps stale results visible but blocks mouse and keyboard navigation while updating', async () => {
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
    const input = screen.getByRole('combobox', { name: '搜索页面和卡片' });
    fireEvent.change(input, { target: { value: 'beta' } });
    const option = screen.getByRole('option');
    expect(option).toBeDisabled();
    fireEvent.click(option);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onOpenDocument).not.toHaveBeenCalled();
    await advance(200);
    await act(async () => {
      pending.resolve({ items: [result()], nextCursor: null });
      await pending.promise;
    });
    await advance(0);
    expect(screen.getByRole('option')).toBeEnabled();
  });

  it('opens with Cmd/Ctrl+K, focuses the named combobox, and restores focus on Escape', async () => {
    const api: DocumentSearchApi = {
      searchDocuments: async () => ({ items: [], nextCursor: null }),
    };
    renderDialog({ api });
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    editor.focus();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
    expect(editor).toHaveFocus();

    fireEvent.keyDown(window, { key: 'K', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
  });

  it('keeps focus inside the modal and offers a pointer-accessible close control', async () => {
    const user = userEvent.setup();
    const api: DocumentSearchApi = {
      searchDocuments: async () => ({ items: [], nextCursor: null }),
    };
    renderDialog({ api, initiallyOpen: true });

    const close = screen.getByRole('button', { name: '关闭搜索' });
    const filterToggle = screen.getByRole('button', { name: '筛选' });
    expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: '全部' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: '页面' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: '卡片' })).toHaveFocus();
    await user.tab();
    expect(filterToggle).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();

    await user.click(close);
    expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
  });

  it('moves through results with Arrow keys and opens the selected source block with Enter', async () => {
    const onOpenDocument = vi.fn();
    const api: DocumentSearchApi = {
      searchDocuments: async () => ({ items: [result()], nextCursor: null }),
    };
    const user = userEvent.setup();
    renderDialog({ api, initiallyOpen: true, initialQuery: 'architecture', onOpenDocument });

    expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();
    expect(await screen.findByRole('option', { name: /Architecture notes/ })).toBeVisible();

    await user.keyboard('{ArrowDown}{Enter}');

    expect(onOpenDocument).toHaveBeenCalledWith('document-1', 'architecture-block');
    expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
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
    await user.click(screen.getByRole('button', { name: '筛选' }));
    await user.click(screen.getByLabelText('筛选页面子树'));
    await user.click(await screen.findByRole('option', { name: 'Selected page（含子页面）' }));
    await user.click(screen.getByLabelText('筛选标签'));
    await user.click(screen.getByRole('option', { name: 'API' }));
    act(() => {
      rendered.queryClient.setQueryData(['document-tree'], []);
      rendered.queryClient.setQueryData(['workspace-tags', ''], []);
    });
    expect(await screen.findByRole('combobox', { name: '筛选页面子树' })).toHaveTextContent('所选页面已不可用');
    expect(screen.getByLabelText('筛选标签')).toHaveTextContent('所选标签已不可用（api）');
    expect(screen.getByLabelText('筛选页面子树')).toHaveTextContent('所选页面已不可用');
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
    await user.click(screen.getByRole('button', { name: '筛选' }));
    await user.click(screen.getByRole('combobox', { name: '筛选更新时间' }));
    await user.click(screen.getByRole('option', { name: '最近 7 天' }));
    await waitFor(() =>
      expect(searchDocuments).toHaveBeenLastCalledWith('notes', null, expect.any(AbortSignal), {
        scope: 'all',
        updatedAfter: expect.any(String),
      }),
    );
    await user.keyboard('{Escape}');
    await user.keyboard('{Control>}k{/Control}');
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
    const options = within(await screen.findByRole('listbox', { name: '搜索结果' })).getAllByRole('option');
    const scrollIntoView = vi.fn();
    for (const option of options) {
      Object.defineProperty(option, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    }

    await user.keyboard('{ArrowDown}{ArrowDown}');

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
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    expect(editor).toBeEnabled();
    expect(editor).toHaveValue('');

    await act(async () => {
      pending.resolve({ items: [], nextCursor: null });
      await pending.promise;
    });
    expect(await screen.findByText('没有找到相关内容。')).toBeVisible();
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

    expect(await screen.findByRole('alert')).toHaveTextContent('搜索暂时不可用');

    await user.click(screen.getByRole('button', { name: '重试搜索' }));
    expect(await screen.findByRole('option', { name: /Architecture notes/ })).toBeVisible();
    expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();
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
    const { container } = renderDialog({
      api,
      initiallyOpen: true,
      initialQuery: 'architecture',
    });

    expect(await screen.findByText('页面 · 正文命中')).toBeVisible();
    expect(screen.getAllByText(/Architecture/i, { selector: 'mark' })).toHaveLength(2);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('.search-result-snippet')).toHaveTextContent(
      'A quiet Architecture context for the workspace.',
    );

    await user.click(screen.getByRole('button', { name: '更多结果' }));
    expect(await screen.findByRole('option', { name: /Architecture decisions/ })).toBeVisible();
    expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();
    expect(within(screen.getByRole('listbox', { name: '搜索结果' })).getAllByRole('option')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '更多结果' })).not.toBeInTheDocument();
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
    const input = screen.getByRole('combobox', { name: '搜索页面和卡片' });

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
  expect(await screen.findByText('卡片 · 来源命中')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '卡片' }));
  await waitFor(() =>
    expect(searchDocuments).toHaveBeenLastCalledWith('搜索', null, expect.any(AbortSignal), { scope: 'captures' }),
  );
  const option = await screen.findByRole('option', { name: /收藏搜索/ });
  await waitFor(() => expect(option).toBeEnabled());
  fireEvent.click(option);
  expect(onOpenCapture).toHaveBeenCalledWith('capture-1');
});

it('keeps blank-query recent documents within document scopes only', async () => {
  navigation.recent = [{ documentId: 'recent-1', title: '最近页面', updatedAt: '2026-09-05T00:00:00Z' }];
  try {
    const searchDocuments = vi.fn(async () => ({ items: [], nextCursor: null }));
    renderDialog({ api: { searchDocuments }, initiallyOpen: true });
    fireEvent.click(screen.getByRole('button', { name: '卡片' }));
    expect(screen.queryByRole('option', { name: /最近页面/ })).not.toBeInTheDocument();
    expect(screen.getByText('输入关键词搜索卡片。')).toBeVisible();
    expect(searchDocuments).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^页面$/ }));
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
  expect(option.querySelector('.search-result-title')).toHaveTextContent('首段可识别的正文');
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
  expect(option.querySelector('.search-result-title')).toHaveTextContent('公开首句。');
  expect(navigation.recent[0]?.title).toBe('未命名页面');
});
