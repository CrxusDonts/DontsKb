import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryKeys, workspaceContentQueryRoots } from '../../../../src/app/query-keys';
import type { DocumentTreeItem } from '../../../../src/features/documents/document-contract';
import type { DocumentTagsApi } from '../../../../src/features/documents/tags/use-document-tags';
import { type AllDocsDataApi, AllDocsView } from '../../../../src/features/workspace/all-docs-view';
import { deferred } from '../../../support/deferred';

afterEach(() => {
  localStorage.clear();
});

const treeItems: readonly DocumentTreeItem[] = [
  { id: 'doc-a', title: '设计规范', parentId: null, sortOrder: '00000001', revision: 2 },
  { id: 'doc-b', title: 'Alpha 指南', parentId: 'doc-a', sortOrder: '00000001', revision: 1 },
  { id: 'doc-c', title: '周报复盘', parentId: null, sortOrder: '00000002', revision: 4 },
];

const allDocsApi: AllDocsDataApi = {
  listDocuments: vi.fn(async () => [
    { id: 'doc-c', title: '周报复盘', updatedAt: '2026-11-21T08:00:00.000Z', revision: 4 },
    { id: 'doc-a', title: '设计规范', updatedAt: '2026-11-20T08:00:00.000Z', revision: 2 },
    { id: 'doc-b', title: 'Alpha 指南', updatedAt: '2026-11-19T08:00:00.000Z', revision: 1 },
  ]),
  listTagDocuments: vi.fn(async tagId =>
    tagId === 'tag-arch'
      ? [{ id: 'doc-a', title: '设计规范', updatedAt: '2026-11-20T08:00:00.000Z', revision: 2 }]
      : [],
  ),
};

const tagsApi: DocumentTagsApi = {
  listWorkspaceTags: vi.fn(async () => [
    { id: 'tag-arch', name: '架构', normalizedName: '架构' },
    { id: 'tag-weekly', name: '周报', normalizedName: '周报' },
  ]),
  listDocumentTags: vi.fn(async () => []),
  replaceDocumentTags: vi.fn(async () => []),
};

function renderView(props: Partial<Parameters<typeof AllDocsView>[0]> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onTagChange = vi.fn();
  const onOpenDocument = vi.fn();
  const onPeekDocument = vi.fn();
  const onCreate = vi.fn();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <AllDocsView
        items={treeItems}
        treePending={false}
        treeError={null}
        retryTree={vi.fn()}
        onTagChange={onTagChange}
        onCreate={onCreate}
        onOpenDocument={onOpenDocument}
        onPeekDocument={onPeekDocument}
        tagsApi={tagsApi}
        allDocsApi={allDocsApi}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { ...view, onTagChange, onOpenDocument, onPeekDocument, onCreate };
}

describe('AllDocsView', () => {
  it('filters by keyword, sorts by title or updated time, switches list/grid mode, and triggers open/peek', async () => {
    const user = userEvent.setup();
    const { onOpenDocument, onPeekDocument } = renderView();

    const list = await screen.findByRole('list');
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('周报复盘');

    await user.click(screen.getByRole('radio', { name: '按标题' }));
    const sortedTitles = ['设计规范', 'Alpha 指南', '周报复盘'].sort((left, right) =>
      left.localeCompare(right, 'zh-CN'),
    );
    expect(within(screen.getByRole('list')).getAllByRole('listitem')[0]).toHaveTextContent(sortedTitles[0]!);

    fireEvent.change(screen.getByRole('searchbox', { name: '筛选文档' }), { target: { value: 'Alpha' } });
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '预览：Alpha 指南' }));
    expect(onPeekDocument).toHaveBeenCalledWith('doc-b');

    await user.click(screen.getByRole('button', { name: /^Alpha 指南/ }));
    expect(onOpenDocument).toHaveBeenCalledWith('doc-b');

    await user.click(screen.getByRole('button', { name: '卡片视图' }));
    expect(screen.getByRole('list')).toHaveAttribute('data-view-mode', 'grid');
    expect(localStorage.getItem('dontskb:all-docs-view-mode')).toBe('grid');
  });

  it('resolves a linked tag beyond the first hundred before declaring it missing', async () => {
    const firstPage = Array.from({ length: 100 }, (_, i) => ({
      id: 'tag-' + i,
      name: 'tag' + i,
      normalizedName: 'tag' + i,
    }));
    const listWorkspaceTags = vi.fn(async (query?: string) =>
      query === '架构' ? [{ id: 'tag-arch', name: '架构', normalizedName: '架构' }] : firstPage,
    );
    renderView({ activeTag: '架构', tagsApi: { ...tagsApi, listWorkspaceTags } });
    expect(await screen.findByText('设计规范')).toBeVisible();
    expect(listWorkspaceTags).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/未找到标签/)).toBeNull();
  });

  it('filters documents by active tag and allows switching/clearing tags', async () => {
    const user = userEvent.setup();
    const { onTagChange } = renderView({ activeTag: '架构' });

    await waitFor(() => expect(screen.getByText('共 1 篇文档')).toBeVisible());
    expect(screen.getByText('设计规范')).toBeVisible();
    expect(screen.queryByText('周报复盘')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '清除标签筛选' }));
    expect(onTagChange).toHaveBeenCalledWith(undefined);
  });

  it('scopes queries under queryKeys.documents, handles tag load errors, unknown tags, 100-item truncation, and pointerdown prefetch', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onPrefetchDocument = vi.fn();
    const onTagChange = vi.fn();
    const manyDocs = Array.from({ length: 100 }, (_, index) => ({
      id: `doc-${index}`,
      title: `文档 ${index}`,
      updatedAt: '2026-11-21T08:00:00.000Z',
      revision: 1,
    }));

    const view = render(
      <QueryClientProvider client={queryClient}>
        <AllDocsView
          items={treeItems}
          treePending={false}
          treeError={null}
          retryTree={vi.fn()}
          onTagChange={onTagChange}
          onCreate={vi.fn()}
          onOpenDocument={vi.fn()}
          onPrefetchDocument={onPrefetchDocument}
          tagsApi={tagsApi}
          allDocsApi={{
            listDocuments: async () => manyDocs,
            listTagDocuments: async () => [],
          }}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('当前最多展示最近 100 篇文档；可输入关键词缩小筛选范围。')).toBeVisible();
    const cachedKeys = queryClient
      .getQueryCache()
      .getAll()
      .map(entry => String(entry.queryKey[0]));
    expect(cachedKeys).toContain(queryKeys.documents.root[0]);
    expect(workspaceContentQueryRoots.has(queryKeys.documents.root[0])).toBe(true);

    fireEvent.pointerDown(screen.getByRole('button', { name: /^文档 0/ }));
    expect(onPrefetchDocument).toHaveBeenCalledWith('doc-0');

    // Unknown ?tag= resolves cleanly to a missing-tag state with clear action.
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <AllDocsView
          items={treeItems}
          treePending={false}
          treeError={null}
          retryTree={vi.fn()}
          activeTag="不存在的标签"
          onTagChange={onTagChange}
          onCreate={vi.fn()}
          onOpenDocument={vi.fn()}
          tagsApi={tagsApi}
          allDocsApi={allDocsApi}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/未找到标签“不存在的标签”/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: '清除筛选' }));
    expect(onTagChange).toHaveBeenCalledWith(undefined);

    // Workspace tags query failure surfaces an alert rather than hanging silently.
    const failingClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={failingClient}>
        <AllDocsView
          items={treeItems}
          treePending={false}
          treeError={null}
          retryTree={vi.fn()}
          activeTag="架构"
          onTagChange={vi.fn()}
          onCreate={vi.fn()}
          onOpenDocument={vi.fn()}
          tagsApi={{
            listWorkspaceTags: async () => {
              throw new Error('tags offline');
            },
            listDocumentTags: async () => [],
            replaceDocumentTags: async () => [],
          }}
          allDocsApi={allDocsApi}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法加载文档列表。');
  });
});

it('waits for the document summaries when the tree yielded no documents', async () => {
  const list = deferred<Awaited<ReturnType<AllDocsDataApi['listDocuments']>>>();
  renderView({ items: [], allDocsApi: { ...allDocsApi, listDocuments: () => list.promise } });
  expect(screen.getByRole('status', { name: '正在加载文档' })).toBeVisible();
  expect(screen.queryByText('工作区还没有文档。')).not.toBeInTheDocument();
  list.resolve([{ id: 'late', title: '稍后返回的页面' }]);
  expect(await screen.findByRole('button', { name: /^稍后返回的页面/ })).toBeVisible();
});

it('keeps previous document rows visible with an inline spinner while switching tag filters', async () => {
  const archLoad = deferred<readonly { id: string; title: string; updatedAt: string; revision: number }[]>();
  const weeklyLoad = deferred<readonly { id: string; title: string; updatedAt: string; revision: number }[]>();
  const customApi: AllDocsDataApi = {
    listDocuments: allDocsApi.listDocuments,
    listTagDocuments: vi.fn(tagId => (tagId === 'tag-arch' ? archLoad.promise : weeklyLoad.promise)),
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const renderWithTag = (activeTag?: string) => (
    <QueryClientProvider client={queryClient}>
      <AllDocsView
        items={treeItems}
        treePending={false}
        treeError={null}
        retryTree={vi.fn()}
        activeTag={activeTag}
        onTagChange={vi.fn()}
        onCreate={vi.fn()}
        onOpenDocument={vi.fn()}
        tagsApi={tagsApi}
        allDocsApi={customApi}
      />
    </QueryClientProvider>
  );

  const view = render(renderWithTag(undefined));
  expect(await screen.findByRole('button', { name: /^周报复盘/ })).toBeVisible();
  await screen.findByRole('button', { name: '架构' });

  // Switch from All -> Tag "架构": keeps previous rows visible without flashing full skeleton.
  view.rerender(renderWithTag('架构'));
  expect(screen.queryByRole('status', { name: '正在加载文档' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^周报复盘/ })).toBeVisible();
  expect(screen.getByRole('status', { name: '正在更新文档列表' })).toBeInTheDocument();

  archLoad.resolve([{ id: 'doc-a', title: '设计规范', updatedAt: '2026-11-20T08:00:00.000Z', revision: 2 }]);
  expect(await screen.findByText('共 1 篇文档')).toBeVisible();
  expect(screen.getByRole('button', { name: /^设计规范/ })).toBeVisible();

  // Switch from Tag "架构" -> Tag "周报": keepPreviousData preserves "设计规范" while fetching "周报".
  view.rerender(renderWithTag('周报'));
  expect(screen.queryByRole('status', { name: '正在加载文档' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^设计规范/ })).toBeVisible();
  expect(screen.getByRole('status', { name: '正在更新文档列表' })).toBeInTheDocument();

  weeklyLoad.resolve([{ id: 'doc-c', title: '周报复盘', updatedAt: '2026-11-21T08:00:00.000Z', revision: 4 }]);
  expect(await screen.findByRole('button', { name: /^周报复盘/ })).toBeVisible();
});
