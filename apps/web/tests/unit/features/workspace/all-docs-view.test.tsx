import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentTagsApi } from '../../../../src/features/documents/tags/use-document-tags';
import { type AllDocsDataApi, AllDocsView } from '../../../../src/features/workspace/all-docs-view';
import type { DocumentTreeItem } from '../../../../src/features/workspace/tree/document-tree';

afterEach(() => {
  localStorage.clear();
});

const treeItems: readonly DocumentTreeItem[] = [
  { id: 'doc-a', workspaceId: 'ws-1', title: '设计规范', parentId: null, sortOrder: '00000001', revision: 2 },
  { id: 'doc-b', workspaceId: 'ws-1', title: 'Alpha 指南', parentId: 'doc-a', sortOrder: '00000001', revision: 1 },
  { id: 'doc-c', workspaceId: 'ws-1', title: '周报复盘', parentId: null, sortOrder: '00000002', revision: 4 },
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

  it('filters documents by active tag and allows switching/clearing tags', async () => {
    const user = userEvent.setup();
    const { onTagChange } = renderView({ activeTag: '架构' });

    await waitFor(() => expect(screen.getByText('共 1 篇文档')).toBeVisible());
    expect(screen.getByText('设计规范')).toBeVisible();
    expect(screen.queryByText('周报复盘')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '清除标签筛选' }));
    expect(onTagChange).toHaveBeenCalledWith(undefined);
  });
});
