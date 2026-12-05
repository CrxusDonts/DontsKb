import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { notifyCaptureCreated } from '../../../../src/features/captures/capture-api';
import { CaptureInbox } from '../../../../src/features/captures/listing/capture-inbox';
import { captureApiMock, captureDetailFixture, captureFixture } from './capture-fixture';

it('supports cursor pagination and immediate local creation insertion in all view', async () => {
  const first = captureFixture({ id: 'cap-1', rawText: '第一张卡片', displayTitle: '第一张卡片', kind: 'note' });
  const second = captureFixture({ id: 'cap-2', rawText: '第二张卡片', displayTitle: '第二张卡片', kind: 'note' });
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: [first], nextCursor: 'cursor-2' })
    .mockRejectedValueOnce(new Error('连接中断'))
    .mockResolvedValueOnce({ items: [second], nextCursor: null });

  const api = captureApiMock({ list });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureInbox api={api} filters={{ view: 'all' }} layout="masonry" onOpen={vi.fn()} onFiltersChange={vi.fn()} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('第一张卡片')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('连接中断');
  expect(screen.getByText('第一张卡片')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试加载更多' }));
  expect(await screen.findByText('第二张卡片')).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({ view: 'all', cursor: 'cursor-2', limit: 24 }, expect.any(AbortSignal));

  act(() => {
    notifyCaptureCreated(
      captureDetailFixture({ id: 'cap-new', kind: 'note', rawText: '刚刚收集的想法', displayTitle: '刚刚收集的想法' }),
    );
  });

  await waitFor(() => expect(screen.getByText('刚刚收集的想法')).toBeVisible());
});

it('shows clear empty filter reset action when filtered list has no matches', async () => {
  const onFiltersChange = vi.fn();
  const api = captureApiMock();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureInbox
        api={api}
        filters={{ view: 'pinned', tag: '不存在' }}
        layout="masonry"
        onOpen={vi.fn()}
        onFiltersChange={onFiltersChange}
      />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('没有匹配的收藏')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '清空筛选' }));
  expect(onFiltersChange).toHaveBeenCalledWith({ view: 'pinned' });
});

it('inserts new unpinned captures after pinned cards and aborts pending polling on unmount', async () => {
  const pinned = captureFixture({
    id: 'cap-pin',
    kind: 'note',
    pinned: true,
    rawText: '置顶参考',
    displayTitle: '置顶参考',
    snapshot: null,
    enrichment: null,
  });
  const unpinned = captureFixture({
    id: 'cap-old',
    kind: 'note',
    pinned: false,
    rawText: '旧普通卡片',
    displayTitle: '旧普通卡片',
    snapshot: {
      status: 'pending',
      origin: 'server',
      title: null,
      description: null,
      siteName: null,
      author: null,
      coverAssetId: null,
      coverWidth: null,
      coverHeight: null,
      hasReadableContent: false,
      errorCode: null,
      fetchedAt: null,
    },
    enrichment: null,
  });
  const pollSignals: (AbortSignal | undefined)[] = [];
  const api = captureApiMock({
    list: vi.fn(async () => ({ items: [pinned, unpinned], nextCursor: null })),
    get: vi.fn(async (id, signal) => {
      pollSignals.push(signal);
      return captureDetailFixture({ ...unpinned, id });
    }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const view = render(
    <QueryClientProvider client={client}>
      <CaptureInbox api={api} filters={{ view: 'all' }} layout="list" onOpen={vi.fn()} onFiltersChange={vi.fn()} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('置顶参考')).toBeVisible();

  act(() => {
    notifyCaptureCreated(
      captureDetailFixture({
        id: 'cap-created',
        kind: 'note',
        pinned: false,
        rawText: '刚新建的普通卡片',
        displayTitle: '刚新建的普通卡片',
        snapshot: null,
        enrichment: null,
      }),
    );
  });

  await waitFor(() => expect(screen.getByText('刚新建的普通卡片')).toBeVisible());
  const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-capture-card]')).map(
    el => el.dataset.captureCard,
  );
  expect(cards).toEqual(['cap-pin', 'cap-created', 'cap-old']);

  await waitFor(() => expect(pollSignals.length).toBeGreaterThanOrEqual(1), { timeout: 4000 });
  expect(pollSignals[0]).toBeDefined();
  expect(pollSignals[0]?.aborted).toBe(false);
  view.unmount();
  expect(pollSignals[0]?.aborted).toBe(true);
});

it('keeps previous cards visible while loading another filter view instead of flashing skeletons', async () => {
  const allCard = captureFixture({
    id: 'cap-all',
    kind: 'note',
    rawText: '全部视图卡片',
    displayTitle: '全部视图卡片',
  });
  const pinnedCard = captureFixture({
    id: 'cap-pinned',
    kind: 'note',
    pinned: true,
    rawText: '星标视图卡片',
    displayTitle: '星标视图卡片',
  });
  let resolvePinned!: (page: { items: (typeof pinnedCard)[]; nextCursor: null }) => void;
  const list = vi.fn(async (options?: { view?: string }) => {
    if (options?.view === 'pinned') {
      return new Promise<{ items: (typeof pinnedCard)[]; nextCursor: null }>(resolve => {
        resolvePinned = resolve;
      });
    }
    return { items: [allCard], nextCursor: null };
  });

  const api = captureApiMock({ list });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <CaptureInbox api={api} filters={{ view: 'all' }} layout="masonry" onOpen={vi.fn()} onFiltersChange={vi.fn()} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('全部视图卡片')).toBeVisible();

  view.rerender(
    <QueryClientProvider client={client}>
      <CaptureInbox
        api={api}
        filters={{ view: 'pinned' }}
        layout="masonry"
        onOpen={vi.fn()}
        onFiltersChange={vi.fn()}
      />
    </QueryClientProvider>,
  );

  // Previous cards stay mounted while the new filter query is in flight (no skeleton wipe).
  expect(screen.getByText('全部视图卡片')).toBeVisible();
  expect(screen.getByRole('status', { name: '正在加载收集内容' })).toBeInTheDocument();

  await act(async () => {
    resolvePinned({ items: [pinnedCard], nextCursor: null });
  });
  expect(await screen.findByText('星标视图卡片')).toBeVisible();
});
