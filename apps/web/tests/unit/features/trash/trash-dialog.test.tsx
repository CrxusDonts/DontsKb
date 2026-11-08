import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { TrashedDocument } from '../../../../src/features/trash/trash-api';
import { TrashDialog, type TrashDialogApi } from '../../../../src/features/trash/trash-dialog';
import { captureFixture } from '../captures/capture-fixture';

function trashPage<T extends TrashedDocument>(items: readonly T[]) {
  return { items, total: items.length, page: 1, pageSize: 50 };
}

function renderDialog(api: TrashDialogApi, onClose = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog open api={api} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

it('shows independent trashed pages and restores with the listed revision without permanent-delete controls', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce(
      trashPage([
        {
          id: 'parent',
          workspaceId: 'workspace-1',
          title: '父页面',
          parentId: null,
          sortOrder: 'a',
          manualSortOrder: false,
          revision: 3,
          status: 'trashed',
          updatedAt: '2026-09-07T02:00:00.000Z',
          trashedAt: '2026-09-07T02:00:00.000Z',
        },
        {
          id: 'child',
          workspaceId: 'workspace-1',
          title: '子页面',
          parentId: 'parent',
          sortOrder: 'a',
          manualSortOrder: false,
          revision: 5,
          status: 'trashed',
          updatedAt: '2026-09-07T02:00:00.000Z',
          trashedAt: '2026-09-07T02:00:00.000Z',
        },
      ]),
    )
    .mockResolvedValueOnce(trashPage([]));
  const restore = vi.fn(async () => ({ revision: 4 }));
  renderDialog({ list, restore });

  expect(await screen.findByRole('heading', { name: '回收站' })).toBeVisible();
  expect(await screen.findByText('子页面')).toBeVisible();
  expect(screen.queryByRole('button', { name: /永久删除/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '恢复父页面' }));

  await waitFor(() => expect(restore).toHaveBeenCalledWith('parent', 3));
  await waitFor(() => expect(screen.getByText('回收站中没有页面。')).toBeVisible());
});

it('guards duplicate restores and keeps an error visible for retry', async () => {
  let reject!: (error: unknown) => void;
  const restore = vi.fn(
    () =>
      new Promise<{ revision: number }>((_resolve, rejectPromise) => {
        reject = rejectPromise;
      }),
  );
  renderDialog({
    list: async () =>
      trashPage([
        {
          id: 'doc',
          workspaceId: 'workspace-1',
          title: '失败页面',
          parentId: null,
          sortOrder: 'a',
          manualSortOrder: false,
          revision: 8,
          status: 'trashed',
          updatedAt: '2026-09-07T02:00:00.000Z',
          trashedAt: '2026-09-07T02:00:00.000Z',
        },
      ]),
    restore,
  });
  const button = await screen.findByRole('button', { name: '恢复失败页面' });

  await act(async () => {
    button.click();
    button.click();
  });
  expect(restore).toHaveBeenCalledTimes(1);
  const dialog = screen.getByRole('dialog', { name: '回收站' });
  expect(dialog).toHaveFocus();
  await userEvent.tab();
  expect(dialog).toHaveFocus();
  reject(new Error('页面版本已变化，请刷新回收站后重试。'));
  expect(await screen.findByRole('alert')).toHaveTextContent('页面版本已变化');
  expect(button).toBeEnabled();
});

it('contains reverse tab navigation after the trash list loads', async () => {
  renderDialog({
    list: async () =>
      trashPage([
        {
          id: 'doc',
          workspaceId: 'workspace-1',
          title: '页面',
          parentId: null,
          sortOrder: 'a',
          manualSortOrder: false,
          revision: 1,
          status: 'trashed',
          updatedAt: '2026-09-07T02:00:00.000Z',
          trashedAt: '2026-09-07T02:00:00.000Z',
        },
      ]),
    restore: vi.fn(),
  });
  const close = await screen.findByRole('button', { name: '关闭回收站' });
  const restore = await screen.findByRole('button', { name: '恢复页面' });
  close.focus();

  await userEvent.tab({ shift: true });

  expect(restore).toHaveFocus();
});

it('switches to the capture trash and restores a capture with its own revision', async () => {
  const capture = captureFixture({ trashedAt: '2026-09-13T03:00:00.000Z', revision: 7 });
  let resolveRefresh!: (page: { items: never[]; nextCursor: null }) => void;
  const captureList = vi
    .fn()
    .mockResolvedValueOnce({ items: [capture], nextCursor: null })
    .mockImplementationOnce(() => new Promise(resolve => (resolveRefresh = resolve)));
  const captureRestore = vi.fn(async () => ({
    captureId: capture.id,
    revision: 8,
    previewStatus: 'ready' as const,
    duplicateUrl: false,
    webPath: `/captures/${capture.id}`,
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog
        open
        api={{ list: vi.fn(async () => trashPage([])), restore: vi.fn() }}
        captureApi={{ list: captureList, restore: captureRestore }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  await waitFor(() =>
    expect(captureList).toHaveBeenNthCalledWith(1, { trashed: true, limit: 50 }, expect.any(AbortSignal)),
  );
  await userEvent.click(await screen.findByRole('button', { name: '恢复收集站点标题' }));

  await waitFor(() => expect(captureRestore).toHaveBeenCalledWith(capture.id, 7));
  await waitFor(() => expect(captureList).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('button', { name: '恢复收集站点标题' })).not.toBeInTheDocument();
  expect(screen.getByText('正在刷新…')).toBeVisible();
  await act(async () => resolveRefresh({ items: [], nextCursor: null }));
  expect(await screen.findByText('回收站中没有收集。')).toBeVisible();
});

it('shows a stable loading placeholder until the first delayed capture page resolves', async () => {
  let resolveList!: (page: { items: never[]; nextCursor: null }) => void;
  const captureList = vi.fn(
    () => new Promise<{ items: never[]; nextCursor: null }>(resolve => (resolveList = resolve)),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog
        open
        api={{ list: vi.fn(async () => trashPage([])), restore: vi.fn() }}
        captureApi={{ list: captureList, restore: vi.fn() }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('radio', { name: '收集' }));

  expect(screen.getByText('正在加载收集回收站…')).toBeVisible();
  expect(screen.getByRole('status')).toHaveClass('loading-placeholder', 'is-compact', 'is-list');
  expect(screen.queryByText('回收站中没有收集。')).not.toBeInTheDocument();
  await act(async () => resolveList({ items: [], nextCursor: null }));
  expect(await screen.findByText('回收站中没有收集。')).toBeVisible();
});

it('keeps both loaded trash kinds when switching and does not request them again', async () => {
  const page = {
    id: 'doc',
    workspaceId: 'workspace-1',
    title: '已删除页面',
    parentId: null,
    sortOrder: 'a',
    manualSortOrder: false,
    revision: 1,
    status: 'trashed' as const,
    updatedAt: '2026-09-07T02:00:00.000Z',
    trashedAt: '2026-09-07T02:00:00.000Z',
  };
  const capture = captureFixture({ displayTitle: '已删除收集', trashedAt: '2026-09-13T03:00:00.000Z' });
  const pageList = vi.fn(async () => trashPage([page]));
  const captureList = vi.fn(async () => ({ items: [capture], nextCursor: null }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog
        open
        api={{ list: pageList, restore: vi.fn() }}
        captureApi={{ list: captureList, restore: vi.fn() }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('已删除页面')).toBeVisible();
  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  expect(await screen.findByText('已删除收集')).toBeVisible();
  await userEvent.click(screen.getByRole('radio', { name: '页面' }));
  expect(screen.getByText('已删除页面')).toBeVisible();
  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  expect(screen.getByText('已删除收集')).toBeVisible();
  expect(pageList).toHaveBeenCalledTimes(1);
  expect(captureList).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/正在加载/)).not.toBeInTheDocument();
});

it('clears retained results while closed and reads fresh data when reopened', async () => {
  const page = (id: string, title: string) => ({
    id,
    workspaceId: 'workspace-1',
    title,
    parentId: null,
    sortOrder: 'a',
    manualSortOrder: false,
    revision: 1,
    status: 'trashed' as const,
    updatedAt: '2026-09-07T02:00:00.000Z',
    trashedAt: '2026-09-07T02:00:00.000Z',
  });
  const list = vi
    .fn()
    .mockResolvedValueOnce(trashPage([page('old', '旧结果')]))
    .mockResolvedValueOnce(trashPage([page('new', '新结果')]));
  const pageApi = { list, restore: vi.fn() };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <TrashDialog open api={pageApi} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('旧结果')).toBeVisible();

  view.rerender(
    <QueryClientProvider client={queryClient}>
      <TrashDialog open={false} api={pageApi} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  view.rerender(
    <QueryClientProvider client={queryClient}>
      <TrashDialog open api={pageApi} onClose={vi.fn()} />
    </QueryClientProvider>,
  );

  expect(screen.getByText('正在加载页面回收站…')).toBeVisible();
  expect(await screen.findByText('新结果')).toBeVisible();
  expect(screen.queryByText('旧结果')).not.toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(2);
});

it('loads capture trash through the public 50-item contract and appends later pages', async () => {
  const first = captureFixture({ id: 'capture-1', displayTitle: '第一页' });
  const second = captureFixture({ id: 'capture-2', displayTitle: '第二页' });
  const captureList = vi
    .fn()
    .mockResolvedValueOnce({ items: [first], nextCursor: 'next-page' })
    .mockResolvedValueOnce({ items: [second], nextCursor: null });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog
        open
        api={{ list: vi.fn(async () => trashPage([])), restore: vi.fn() }}
        captureApi={{ list: captureList, restore: vi.fn() }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  expect(await screen.findByText('第一页')).toBeVisible();
  expect(captureList).toHaveBeenNthCalledWith(1, { trashed: true, limit: 50 }, expect.any(AbortSignal));
  await userEvent.click(screen.getByRole('button', { name: '加载更多收集' }));

  expect(await screen.findByText('第二页')).toBeVisible();
  expect(screen.getByText('第一页')).toBeVisible();
  expect(captureList).toHaveBeenNthCalledWith(
    2,
    { trashed: true, limit: 50, cursor: 'next-page' },
    expect.any(AbortSignal),
  );
  expect(screen.queryByRole('button', { name: '加载更多收集' })).not.toBeInTheDocument();
});

it('cancels an in-flight capture request when switching trash kinds', async () => {
  let requestSignal: AbortSignal | undefined;
  const captureList = vi.fn(
    (_options, signal?: AbortSignal) =>
      new Promise<never>(() => {
        requestSignal = signal;
      }),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog
        open
        api={{ list: vi.fn(async () => trashPage([])), restore: vi.fn() }}
        captureApi={{ list: captureList, restore: vi.fn() }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  await waitFor(() => expect(requestSignal).toBeDefined());
  await userEvent.click(screen.getByRole('radio', { name: '页面' }));

  expect(requestSignal?.aborted).toBe(true);
  expect(await screen.findByText('回收站中没有页面。')).toBeVisible();
});

it('shows a retry action when the capture trash request fails', async () => {
  const captureList = vi
    .fn()
    .mockRejectedValueOnce(new Error('无法读取收集回收站'))
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog
        open
        api={{ list: vi.fn(async () => trashPage([])), restore: vi.fn() }}
        captureApi={{ list: captureList, restore: vi.fn() }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('无法读取收集回收站');
  await userEvent.click(screen.getByRole('button', { name: '重试' }));

  expect(await screen.findByText('回收站中没有收集。')).toBeVisible();
  expect(captureList).toHaveBeenCalledTimes(2);
});

it('loads a later page using the real server total and keeps earlier rows on an append failure', async () => {
  const items = Array.from({ length: 51 }, (_, index) => ({
    id: `trash-${index}`,
    title: `页面 ${index}`,
    revision: 1,
    trashedAt: '2026-11-07T00:00:00Z',
  }));
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: items.slice(0, 50), total: 51, page: 1, pageSize: 50 })
    .mockRejectedValueOnce(new Error('下一页暂不可用'))
    .mockResolvedValueOnce({ items: items.slice(50), total: 51, page: 2, pageSize: 50 });
  renderDialog({ list, restore: vi.fn() });
  await screen.findByText('页面 0');
  await userEvent.click(screen.getByRole('button', { name: '加载更多页面' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('下一页暂不可用');
  expect(screen.getByText('页面 0')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /^重试$/ }));
  expect(await screen.findByText('页面 50')).toBeVisible();
  expect(screen.queryByRole('button', { name: '加载更多页面' })).not.toBeInTheDocument();
  expect(list.mock.calls.map(call => call[1])).toEqual([
    { page: 1, pageSize: 50 },
    { page: 2, pageSize: 50 },
    { page: 2, pageSize: 50 },
  ]);
});

it('aborts a pending page append on close after revisiting a cached trash kind', async () => {
  let signal: AbortSignal | undefined;
  const list = vi
    .fn()
    .mockResolvedValueOnce({
      items: [{ id: 'one', title: '第一页', revision: 1, trashedAt: '2026-11-08T00:00:00Z' }],
      total: 2,
      page: 1,
      pageSize: 1,
    })
    .mockImplementationOnce((requestSignal?: AbortSignal) => {
      signal = requestSignal;
      return new Promise(() => {});
    });
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <TrashDialog
        open
        api={{ list, restore: vi.fn() }}
        captureApi={{ list: async () => ({ items: [], nextCursor: null }), restore: vi.fn() }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
  await screen.findByText('第一页');
  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  await screen.findByText('回收站中没有收集。');
  await userEvent.click(screen.getByRole('radio', { name: '页面' }));
  await userEvent.click(screen.getByRole('button', { name: '加载更多页面' }));
  expect(signal?.aborted).toBe(false);
  view.unmount();
  expect(signal?.aborted).toBe(true);
});
