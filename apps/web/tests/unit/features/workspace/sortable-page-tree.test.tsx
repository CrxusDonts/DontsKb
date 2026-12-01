import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import type { DocumentApi, MoveDocumentResult } from '../../../../src/features/documents/use-document';
import { DocumentMoveConflictError } from '../../../../src/features/documents/use-document';
import type { DocumentTreeItem } from '../../../../src/features/workspace/tree/document-tree';
import { PageTree } from '../../../../src/features/workspace/tree/page-tree';
import { SortablePageTree } from '../../../../src/features/workspace/tree/sortable-page-tree';
import { useDocumentTree } from '../../../../src/features/workspace/tree/use-document-tree';

function treeItem(id: string, ownerId: string, sortOrder: string): DocumentTreeItem {
  return { id, ownerId, title: id, parentId: null, sortOrder, revision: 1 };
}

function documentApi(overrides: Partial<DocumentApi> = {}): DocumentApi {
  const document = {
    id: 'alpha',
    workspaceId: 'workspace-1',
    title: 'alpha',
    content: createEmptyDocument('block-1'),
    contentSchemaVersion: 10 as const,
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  return {
    getDocument: async () => document,
    updateDocument: async ({ baseRevision }) => ({ revision: baseRevision + 1 }),
    createDocument: async ({ title, content }) => ({ ...document, title, content }),
    listDocumentTree: async () => [],
    listBacklinks: async () => [],
    moveDocument: async input => [
      {
        ...document,
        id: input.documentId,
        workspaceId: 'workspace-1',
        title: input.documentId,
        parentId: input.targetParentId,
        sortOrder: 'a',
        revision: document.revision,
      },
    ],
    ...overrides,
  };
}

function withQueryClient(children: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    queryClient,
    rendered: render(<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>),
  };
}

it('navigates the tree by keyboard without opening pages or expanding on title clicks', async () => {
  const open = vi.fn();
  render(
    <SortablePageTree
      items={[
        treeItem('alpha', 'workspace-1', 'a'),
        { ...treeItem('child', 'workspace-1', 'b'), parentId: 'alpha' },
        treeItem('beta', 'workspace-1', 'c'),
      ]}
      onOpenDocument={open}
      onMoveDocument={async () => undefined}
    />,
  );
  const alpha = screen.getByRole('treeitem', { name: 'alpha' });
  act(() => alpha.focus());
  await userEvent.keyboard('{ArrowLeft}');
  expect(screen.queryByRole('button', { name: 'child' })).not.toBeInTheDocument();
  await userEvent.keyboard('{ArrowDown}');
  await waitFor(() => expect(screen.getByRole('treeitem', { name: 'beta' })).toHaveFocus());
  await userEvent.keyboard('{Enter}');
  expect(open).toHaveBeenCalledWith('beta');
  await userEvent.click(screen.getByRole('button', { name: 'alpha' }));
  expect(screen.queryByRole('button', { name: 'child' })).not.toBeInTheDocument();
});

it('attaches application/x-dontskb-document payload on drag start for Agent composer drops', () => {
  render(
    <SortablePageTree
      items={[{ ...treeItem('alpha', 'workspace-1', 'a'), title: '产品架构设计' }]}
      onMoveDocument={async () => undefined}
    />,
  );
  const row = screen.getByRole('treeitem', { name: '产品架构设计' });
  const setData = vi.fn();
  fireEvent.dragStart(row, { dataTransfer: { setData, effectAllowed: 'none' } });
  expect(setData).toHaveBeenCalledWith(
    'application/x-dontskb-document',
    JSON.stringify({ id: 'alpha', title: '产品架构设计' }),
  );
});

it('opens a target-specific context menu without navigating and restores focus on Escape', async () => {
  const open = vi.fn();
  const createPage = vi.fn();
  render(
    <SortablePageTree
      items={[treeItem('alpha', 'workspace-1', 'a'), treeItem('beta', 'workspace-1', 'b')]}
      currentDocumentId="alpha"
      onOpenDocument={open}
      onMoveDocument={async () => undefined}
      onCreatePage={createPage}
    />,
  );
  const beta = screen.getByRole('treeitem', { name: 'beta' });
  fireEvent.contextMenu(beta, { clientX: 40, clientY: 60 });

  const menu = screen.getByRole('menu', { name: '页面操作：beta' });
  expect(menu).toBeVisible();
  expect(open).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '打开页面' })).toHaveFocus());
  await userEvent.click(screen.getByRole('menuitem', { name: '新建子页面' }));
  expect(createPage).toHaveBeenCalledWith('beta');
  expect(open).not.toHaveBeenCalled();

  beta.focus();
  fireEvent.keyDown(beta, { key: 'F10', shiftKey: true });
  expect(screen.getByRole('menu', { name: '页面操作：beta' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(beta).toHaveFocus());
});

it('exposes the same page menu from the touch-friendly more button', async () => {
  render(<SortablePageTree items={[treeItem('alpha', 'workspace-1', 'a')]} onMoveDocument={async () => undefined} />);
  const trigger = screen.getByRole('button', { name: '页面操作：alpha' });
  await userEvent.click(trigger);
  expect(screen.getByRole('menu', { name: '页面操作：alpha' })).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: '新建子页面' })).not.toBeInTheDocument();
});

it('renders only current-workspace server pages with active navigation and a single row action', async () => {
  const openDocument = vi.fn();
  const createPage = vi.fn();
  const api = documentApi({
    listDocumentTree: async () => [
      treeItem('alpha', 'workspace-1', 'a'),
      treeItem('foreign', 'workspace-2', 'b'),
      treeItem('beta', 'workspace-1', 'c'),
    ],
  });
  withQueryClient(
    <PageTree
      api={api}
      workspaceId="workspace-1"
      currentDocumentId="beta"
      onOpenDocument={openDocument}
      onCreatePage={createPage}
    />,
  );

  const pages = await screen.findByRole('tree', { name: '工作区页面' });
  expect(within(pages).getByRole('button', { name: 'alpha' })).toBeVisible();
  expect(within(pages).getByRole('button', { name: 'beta' })).toHaveAttribute('aria-current', 'page');
  expect(within(pages).queryByText('foreign')).not.toBeInTheDocument();
  expect(within(pages).queryByRole('button', { name: '移动页面：beta' })).not.toBeInTheDocument();
  expect(within(pages).getAllByRole('button')).toHaveLength(4);

  await userEvent.click(within(pages).getByRole('button', { name: 'alpha' }));
  expect(openDocument).toHaveBeenCalledWith('alpha');
  await userEvent.click(within(pages).getByRole('button', { name: '页面操作：alpha' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '新建子页面' }));
  expect(createPage).toHaveBeenCalledWith('alpha');
});

it('moves a focused page with the dnd-kit keyboard sensor', async () => {
  const alpha = treeItem('alpha', 'workspace-1', 'a');
  const beta = treeItem('beta', 'workspace-1', 'b');
  const moveDocument = vi.fn(async () => undefined);
  render(<SortablePageTree items={[alpha, beta]} onMoveDocument={moveDocument} />);
  const handle = screen.getByRole('treeitem', { name: 'beta' });
  const rows = screen.getByRole('tree', { name: '工作区页面' }).querySelectorAll('li');
  vi.spyOn(rows[0]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 32));
  vi.spyOn(rows[1]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 32, 200, 32));
  handle.focus();

  fireEvent.keyDown(handle, { code: 'Space' });
  await waitFor(() => expect(handle).toHaveAttribute('data-dragging', 'true'));
  fireEvent.keyDown(handle, { code: 'ArrowUp' });
  fireEvent.keyDown(handle, { code: 'Space' });

  await waitFor(() =>
    expect(moveDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: 'beta',
        targetParentId: null,
        beforeDocumentId: 'alpha',
      }),
    ),
  );
});

it.each([
  { parentId: null, offset: 12, targetParentId: 'alpha' },
  { parentId: 'alpha', offset: -12, targetParentId: null },
])(
  'moves a page horizontally on its own row from $parentId to $targetParentId with the pointer sensor',
  async ({ parentId, offset, targetParentId }) => {
    const alpha = treeItem('alpha', 'workspace-1', 'a');
    const beta = { ...treeItem('beta', 'workspace-1', 'b'), parentId };
    const moveDocument = vi.fn(async () => undefined);
    render(<SortablePageTree items={[alpha, beta]} onMoveDocument={moveDocument} />);
    if (parentId) await userEvent.click(screen.getByRole('button', { name: '展开页面：alpha' }));
    const handle = screen.getByRole('treeitem', { name: 'beta' });
    const rows = screen.getByRole('tree', { name: '工作区页面' }).querySelectorAll('li');
    vi.spyOn(rows[0]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 32));
    vi.spyOn(rows[1]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 32, 200, 32));

    fireEvent.pointerDown(handle, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 48 });
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 100 + offset, clientY: 48 });
    await waitFor(() => expect(handle).toHaveAttribute('data-dragging', 'true'));
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 100 + offset, clientY: 48 });
    vi.useFakeTimers();
    try {
      fireEvent.pointerUp(document, { pointerId: 1 });
      expect(moveDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          documentId: 'beta',
          targetParentId,
          beforeDocumentId: null,
          optimisticItems: expect.arrayContaining([expect.objectContaining({ id: 'beta', parentId: targetParentId })]),
        }),
      );
    } finally {
      // The pointer sensor defers removing its document-wide click suppression after a drop.
      await act(async () => vi.runOnlyPendingTimersAsync());
      vi.useRealTimers();
    }
  },
);

it('does not send a move when a keyboard drop keeps the parent and sibling position', async () => {
  const moveDocument = vi.fn(async () => undefined);
  render(
    <SortablePageTree
      items={[treeItem('alpha', 'workspace-1', 'a'), treeItem('beta', 'workspace-1', 'b')]}
      onMoveDocument={moveDocument}
    />,
  );
  const handle = screen.getByRole('treeitem', { name: 'beta' });
  const rows = screen.getByRole('tree', { name: '工作区页面' }).querySelectorAll('li');
  vi.spyOn(rows[0]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 32));
  vi.spyOn(rows[1]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 32, 200, 32));
  handle.focus();

  fireEvent.keyDown(handle, { code: 'Space' });
  await waitFor(() => expect(handle).toHaveAttribute('data-dragging', 'true'));
  fireEvent.keyDown(handle, { code: 'Space' });

  await waitFor(() => expect(handle).not.toHaveAttribute('data-dragging', 'true'));
  expect(moveDocument).not.toHaveBeenCalled();
});

function MoveHarness({ api, optimisticItems }: { api: DocumentApi; optimisticItems: readonly DocumentTreeItem[] }) {
  const tree = useDocumentTree(api, 'workspace-1');
  return (
    <div>
      <ol aria-label="Query pages">
        {tree.items.map(item => (
          <li key={item.id}>{item.id}</li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() =>
          void tree.moveDocument({
            documentId: 'beta',
            targetParentId: null,
            beforeDocumentId: 'alpha',
            optimisticItems,
          })
        }
      >
        Move beta
      </button>
      {tree.moveError === null ? null : <p role="alert">{tree.moveError}</p>}
    </div>
  );
}

it('invalidates the document-tree query after a successful move', async () => {
  const alpha = treeItem('alpha', 'workspace-1', 'a');
  const beta = treeItem('beta', 'workspace-1', 'b');
  const listDocumentTree = vi.fn(async () => [alpha, beta]);
  const moveDocument = vi.fn(async () => [
    alpha,
    {
      ...beta,
      sortOrder: '0',
      content: createEmptyDocument('beta-block'),
      contentSchemaVersion: 10 as const,
      updatedAt: '2026-09-05T00:01:00.000Z',
      revision: 1,
    },
  ]);
  const api = documentApi({ listDocumentTree, moveDocument });
  withQueryClient(<MoveHarness api={api} optimisticItems={[{ ...beta, sortOrder: '0' }, alpha]} />);

  await screen.findByText('alpha');
  await userEvent.click(screen.getByRole('button', { name: 'Move beta' }));

  await waitFor(() => expect(listDocumentTree).toHaveBeenCalledTimes(2));
  expect(moveDocument).toHaveBeenCalledWith({
    documentId: 'beta',
    targetParentId: null,
    beforeDocumentId: 'alpha',
  });
});

it('retains existing navigation on background refresh failure and offers a retry', async () => {
  const listDocumentTree = vi.fn(async () => [treeItem('alpha', 'workspace-1', 'a')]);
  const api = documentApi({ listDocumentTree });
  const { queryClient } = withQueryClient(<PageTree api={api} />);
  const original = await screen.findByRole('button', { name: 'alpha' });
  listDocumentTree.mockRejectedValueOnce(new Error('Offline'));
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['document-tree'] });
  });
  expect(screen.getByRole('button', { name: 'alpha' })).toBe(original);
  expect(await screen.findByRole('alert')).toHaveTextContent('目录暂时无法更新');
  await userEvent.click(screen.getByRole('button', { name: '重试' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'alpha' })).toBe(original);
});

it('rolls back a failed optimistic move, refetches conflicts, and exposes the retry message', async () => {
  const alpha = treeItem('alpha', 'workspace-1', 'a');
  const beta = treeItem('beta', 'workspace-1', 'b');
  const listDocumentTree = vi.fn(async () => [alpha, beta]);
  let rejectMove: ((error: Error) => void) | undefined;
  const moveDocument = vi.fn(
    () =>
      new Promise<MoveDocumentResult>((_resolve, reject) => {
        rejectMove = reject;
      }),
  );
  const api = documentApi({ listDocumentTree, moveDocument });
  withQueryClient(<MoveHarness api={api} optimisticItems={[{ ...beta, sortOrder: '0' }, alpha]} />);
  await screen.findByText('alpha');

  await userEvent.click(screen.getByRole('button', { name: 'Move beta' }));
  await waitFor(() => {
    expect(
      within(screen.getByRole('list', { name: 'Query pages' }))
        .getAllByRole('listitem')
        .map(row => row.textContent),
    ).toEqual(['beta', 'alpha']);
  });
  rejectMove?.(new DocumentMoveConflictError());

  expect(await screen.findByRole('alert')).toHaveTextContent('页面位置已变化，请重试');
  await waitFor(() => {
    expect(
      within(screen.getByRole('list', { name: 'Query pages' }))
        .getAllByRole('listitem')
        .map(row => row.textContent),
    ).toEqual(['alpha', 'beta']);
    expect(listDocumentTree).toHaveBeenCalledTimes(2);
  });
});

it('moves a page from its menu without offering itself or descendants as destinations', async () => {
  const move = vi.fn(async () => undefined);
  const items = [
    treeItem('alpha', 'workspace-1', 'a'),
    { ...treeItem('child', 'workspace-1', 'b'), parentId: 'alpha' },
    treeItem('beta', 'workspace-1', 'c'),
  ];
  render(<SortablePageTree items={items} onMoveDocument={move} />);
  await userEvent.click(screen.getByRole('button', { name: '页面操作：alpha' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '移动页面' }));
  expect(screen.queryByRole('menuitem', { name: '移动到：alpha' })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: '移动到：child' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('menuitem', { name: '移动到：beta' }));
  expect(move).toHaveBeenCalledWith(
    expect.objectContaining({ documentId: 'alpha', targetParentId: 'beta', beforeDocumentId: null }),
  );
});

it('reveals newly current descendants without taking focus from the editor', async () => {
  const items = [
    treeItem('alpha', 'workspace-1', 'a'),
    { ...treeItem('child', 'workspace-1', 'b'), parentId: 'alpha' },
    { ...treeItem('grandchild', 'workspace-1', 'c'), parentId: 'child' },
    treeItem('beta', 'workspace-1', 'd'),
    { ...treeItem('other', 'workspace-1', 'e'), parentId: 'beta' },
  ];
  const tree = (currentDocumentId: string) => (
    <>
      <textarea aria-label="正文" />
      <div className="page-tree-scroll">
        <SortablePageTree items={items} currentDocumentId={currentDocumentId} onMoveDocument={async () => undefined} />
      </div>
    </>
  );
  const view = render(tree('alpha'));
  expect(screen.queryByRole('button', { name: 'child' })).not.toBeInTheDocument();
  screen.getByRole('textbox', { name: '正文' }).focus();
  view.rerender(tree('child'));
  await screen.findByRole('button', { name: 'child' });
  expect(screen.getByRole('button', { name: '折叠页面：alpha' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByRole('button', { name: 'grandchild' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'other' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '正文' })).toHaveFocus();
});

it('uses a cold public preview then cached content for unnamed labels without body requests', async () => {
  const unnamed = {
    ...treeItem('unnamed', 'workspace-1', 'a'),
    title: '未命名页面',
    previewText: '冷缓存摘要。后文。',
  };
  const getDocument = vi.fn();
  const api = documentApi({ listDocumentTree: async () => [unnamed], getDocument });
  const view = withQueryClient(<PageTree api={api} />);
  await screen.findByRole('button', { name: '冷缓存摘要。' });
  await act(async () =>
    view.queryClient.setQueryData(['document', 'unnamed'], {
      id: 'unnamed',
      title: '未命名页面',
      ownerId: 'workspace-1',
      revision: 1,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [] },
          { type: 'paragraph', content: [{ type: 'text', text: '缓存中的第一句正文' }] },
        ],
      },
    }),
  );
  await screen.findByRole('button', { name: '缓存中的第一句正文' });
  expect(getDocument).not.toHaveBeenCalled();
  expect(view.queryClient.getQueryData(['document-tree'])).toEqual([unnamed]);
});

it('scrolls only the tree container to a current row below its viewport', async () => {
  const items = [treeItem('alpha', 'workspace-1', 'a'), treeItem('beta', 'workspace-1', 'b')];
  const tree = (currentDocumentId: string) => (
    <>
      <textarea aria-label="滚动测试正文" />
      <div className="page-tree-scroll">
        <SortablePageTree items={items} currentDocumentId={currentDocumentId} onMoveDocument={async () => undefined} />
      </div>
    </>
  );
  const view = render(tree('alpha'));
  const scroll = view.container.querySelector<HTMLElement>('.page-tree-scroll')!;
  const beta = view.container.querySelector<HTMLElement>('[data-page-id="beta"]')!;
  vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 10, 220, 100));
  vi.spyOn(beta, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 220, 220, 36));
  scroll.scrollTop = 50;
  const editor = screen.getByRole('textbox', { name: '滚动测试正文' });
  editor.focus();
  const documentScroll = window.scrollY;
  view.rerender(tree('beta'));
  await waitFor(() => expect(scroll.scrollTop).toBe(196));
  expect(window.scrollY).toBe(documentScroll);
  expect(editor).toHaveFocus();
});

it('reveals the same current page after returning from a route without a selected document', async () => {
  const items = [
    treeItem('alpha', 'workspace-1', 'a'),
    { ...treeItem('child', 'workspace-1', 'b'), parentId: 'alpha' },
  ];
  const tree = (id?: string) => (
    <div className="page-tree-scroll">
      <SortablePageTree items={items} currentDocumentId={id} onMoveDocument={async () => undefined} />
    </div>
  );
  const view = render(tree('child'));
  await userEvent.click(screen.getByRole('button', { name: '折叠页面：alpha' }));
  expect(screen.queryByRole('button', { name: 'child' })).not.toBeInTheDocument();
  view.rerender(tree());
  view.rerender(tree('child'));
  await screen.findByRole('button', { name: 'child' });
});
