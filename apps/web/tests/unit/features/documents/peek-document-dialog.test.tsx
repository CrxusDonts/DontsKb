import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PeekDocumentDialog } from '../../../../src/features/documents/peek-document-dialog';
import type { DocumentTagsApi } from '../../../../src/features/documents/tags/use-document-tags';
import {
  type DocumentApi,
  DocumentNotFoundError,
  type DocumentSnapshot,
} from '../../../../src/features/documents/use-document';

const snapshot: DocumentSnapshot = {
  id: 'doc-child',
  ownerId: 'workspace-1',
  title: '目标预览文档',
  content: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'p-1' },
        content: [{ type: 'text', text: '这是只读就地预览的正文内容。' }],
      },
    ],
  },
  contentSchemaVersion: 10,
  revision: 3,
  updatedAt: '2026-11-20T10:00:00.000Z',
};

function makeApi(overrides: Partial<DocumentApi> = {}): DocumentApi {
  return {
    getDocument: vi.fn(async () => snapshot),
    updateDocument: vi.fn(async ({ baseRevision }) => ({ revision: baseRevision + 1 })),
    createDocument: vi.fn(async () => snapshot),
    listDocumentTree: vi.fn(async () => [
      { id: 'doc-parent', workspaceId: 'workspace-1', title: '架构笔记', parentId: null, sortOrder: '00000001' },
      {
        id: 'doc-child',
        workspaceId: 'workspace-1',
        title: '目标预览文档',
        parentId: 'doc-parent',
        sortOrder: '00000001',
      },
    ]),
    listBacklinks: vi.fn(async () => []),
    moveDocument: vi.fn(async () => []),
    ...overrides,
  };
}

describe('PeekDocumentDialog', () => {
  it('renders document title, path, word count, tags and read-only content without mutating drafts', async () => {
    const api = makeApi();
    const tagsApi: DocumentTagsApi = {
      listWorkspaceTags: vi.fn(async () => []),
      listDocumentTags: vi.fn(async () => [{ id: 't-1', name: '架构', normalizedName: '架构' }]),
      replaceDocumentTags: vi.fn(async () => []),
    };
    const onClose = vi.fn();
    const onOpenFullPage = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <PeekDocumentDialog
          documentId="doc-child"
          targetBlockId="p-1"
          api={api}
          tagsApi={tagsApi}
          onClose={onClose}
          onOpenFullPage={onOpenFullPage}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: '目标预览文档' })).toBeVisible();
    await waitFor(() => expect(screen.getByText('架构笔记')).toBeVisible());
    expect(screen.getByText('14 字')).toBeVisible();
    expect(await screen.findByText('架构')).toBeVisible();
    expect(await screen.findByText('这是只读就地预览的正文内容。')).toBeVisible();
    expect(api.updateDocument).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: '在当前页打开' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onOpenFullPage).toHaveBeenCalledWith('doc-child', 'p-1');
  });

  it('checks current access before showing a cached article when a reference is opened', async () => {
    let refuse!: () => void;
    const api = makeApi({
      getDocument: vi.fn(
        () =>
          new Promise<DocumentSnapshot>((_, reject) => {
            refuse = () => reject(new DocumentNotFoundError());
          }),
      ),
    });
    const tagsApi: DocumentTagsApi = {
      listWorkspaceTags: vi.fn(async () => []),
      listDocumentTags: vi.fn(async () => []),
      replaceDocumentTags: vi.fn(async () => []),
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(['document', 'doc-child'], snapshot);

    render(
      <QueryClientProvider client={queryClient}>
        <PeekDocumentDialog
          documentId="doc-child"
          api={api}
          tagsApi={tagsApi}
          onClose={vi.fn()}
          onOpenFullPage={vi.fn()}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(api.getDocument).toHaveBeenCalledOnce());
    expect(screen.queryByRole('heading', { name: snapshot.title })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '在当前页打开' })).not.toBeInTheDocument();
    refuse();
    expect(await screen.findByRole('alert')).toHaveTextContent('此页面已删除或你没有访问权限');
  });

  it('resets scroll position on documentId change, guards invalid updatedAt, and preserves color/highlight marks', async () => {
    const secondSnapshot: DocumentSnapshot = {
      id: 'doc-second',
      ownerId: 'workspace-1',
      title: '第二篇预览文档',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'p-2' },
            content: [
              {
                type: 'text',
                text: '彩色高亮正文',
                marks: [
                  { type: 'textColor', attrs: { color: '#326b46' } },
                  { type: 'highlight', attrs: { color: '#dcecdf' } },
                ],
              },
            ],
          },
        ],
      },
      contentSchemaVersion: 10,
      revision: 1,
      updatedAt: 'not-a-valid-date',
    };
    const api = makeApi({
      getDocument: vi.fn(async id => (id === 'doc-second' ? secondSnapshot : snapshot)),
    });
    const tagsApi: DocumentTagsApi = {
      listWorkspaceTags: vi.fn(async () => []),
      listDocumentTags: vi.fn(async () => []),
      replaceDocumentTags: vi.fn(async () => []),
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const rendered = render(
      <QueryClientProvider client={queryClient}>
        <PeekDocumentDialog
          documentId="doc-child"
          api={api}
          tagsApi={tagsApi}
          onClose={vi.fn()}
          onOpenFullPage={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: '目标预览文档' });

    const dialog = screen.getByRole('dialog');
    const scrollContainer = dialog.querySelector<HTMLElement>('.overflow-y-auto')!;
    scrollContainer.scrollTop = 240;

    rendered.rerender(
      <QueryClientProvider client={queryClient}>
        <PeekDocumentDialog
          documentId="doc-second"
          api={api}
          tagsApi={tagsApi}
          onClose={vi.fn()}
          onOpenFullPage={vi.fn()}
        />
      </QueryClientProvider>,
    );

    await screen.findByRole('heading', { name: '第二篇预览文档' });
    expect(scrollContainer.scrollTop).toBe(0);
    expect(dialog).not.toHaveTextContent('Invalid Date');
    const coloredText = screen.getByText('彩色高亮正文');
    expect(coloredText).toHaveAttribute('data-text-color', '#326b46');
    expect(coloredText.closest('mark')).toHaveAttribute('data-color', '#dcecdf');
  });

  it('renders ancestor path for server-shaped tree nodes that omit workspaceId', async () => {
    const api = makeApi({
      listDocumentTree: vi.fn(async () => [
        {
          id: 'doc-root',
          title: '知识库总览',
          parentId: null,
          position: 0,
          sortOrder: '00000000',
          manualSortOrder: true,
        },
        {
          id: 'doc-parent',
          title: '产品方案',
          parentId: 'doc-root',
          position: 0,
          sortOrder: '00000000',
          manualSortOrder: true,
        },
        {
          id: 'doc-child',
          title: '目标预览文档',
          parentId: 'doc-parent',
          position: 0,
          sortOrder: '00000000',
          manualSortOrder: true,
        },
      ]),
    });
    const tagsApi: DocumentTagsApi = {
      listWorkspaceTags: vi.fn(async () => []),
      listDocumentTags: vi.fn(async () => []),
      replaceDocumentTags: vi.fn(async () => []),
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <PeekDocumentDialog
          documentId="doc-child"
          api={api}
          tagsApi={tagsApi}
          onClose={vi.fn()}
          onOpenFullPage={vi.fn()}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText('知识库总览 / 产品方案')).toBeVisible());
  });
});
