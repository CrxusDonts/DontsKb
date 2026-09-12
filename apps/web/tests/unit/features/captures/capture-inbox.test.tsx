import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { type CaptureApi, captureKeys, notifyCaptureCreated } from '../../../../src/features/captures/capture-api';
import { CaptureInbox } from '../../../../src/features/captures/capture-inbox';
import { captureFixture } from './capture-fixture';

function setup(api: CaptureApi, filters = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onFiltersChange = vi.fn();
  const onCollect = vi.fn();
  const result = render(
    <QueryClientProvider client={client}>
      <CaptureInbox api={api} filters={filters} onFiltersChange={onFiltersChange} onCollect={onCollect} />
    </QueryClientProvider>,
  );
  return { ...result, client, onFiltersChange, onCollect };
}

it('separates all query filters and loads subsequent cursors with 20 items per request', async () => {
  const list = vi
    .fn<CaptureApi['list']>()
    .mockResolvedValueOnce({ items: [captureFixture()], nextCursor: 'page-2' })
    .mockResolvedValue({ items: [captureFixture({ id: 'capture-2', displayTitle: '第二张' })], nextCursor: null });
  setup({ list }, { query: '设计', kind: 'link', source: 'extension', trashed: false });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  expect(list.mock.calls[0]?.[0]).toEqual({
    query: '设计',
    kind: 'link',
    source: 'extension',
    trashed: false,
    limit: 20,
  });
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  await screen.findByRole('link', { name: '打开卡片：第二张' });
  expect(list.mock.calls[1]?.[0]).toMatchObject({ cursor: 'page-2', limit: 20 });
  const base = captureKeys.list({});
  for (const filter of [{ query: 'q' }, { kind: 'note' as const }, { source: 'cli' as const }, { trashed: true }])
    expect(captureKeys.list(filter)).not.toEqual(base);
});

it('distinguishes empty and filtered states and connects collect and clear actions', async () => {
  const empty = setup({ list: async () => ({ items: [], nextCursor: null }) });
  fireEvent.click(await screen.findByRole('button', { name: '收集一张卡片' }));
  expect(empty.onCollect).toHaveBeenCalledOnce();
  empty.unmount();
  const filtered = setup({ list: async () => ({ items: [], nextCursor: null }) }, { kind: 'image' });
  fireEvent.click(await screen.findByRole('button', { name: '清除筛选' }));
  expect(filtered.onFiltersChange).toHaveBeenCalledWith({});
});

it('holds external arrivals until the user refreshes and resets pagination', async () => {
  const list = vi.fn<CaptureApi['list']>().mockResolvedValue({ items: [captureFixture()], nextCursor: 'next' });
  const { client } = setup({ list });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  list.mockResolvedValue({ items: [captureFixture({ id: 'new', displayTitle: '新收藏' })], nextCursor: null });
  act(() => notifyCaptureCreated());
  expect(screen.queryByRole('link', { name: '打开卡片：新收藏' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '有新内容，点击刷新' }));
  await screen.findByRole('link', { name: '打开卡片：新收藏' });
  expect(client.getQueryData(captureKeys.list({}))).toMatchObject({ pageParams: [undefined] });
});

it('inserts a just-created local card only at the top of the unfiltered inbox', async () => {
  setup({ list: async () => ({ items: [captureFixture()], nextCursor: null }) });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  act(() => notifyCaptureCreated(captureFixture({ id: 'local', displayTitle: '刚刚收集' })));
  await screen.findByRole('link', { name: '打开卡片：刚刚收集' });
  expect(screen.queryByRole('button', { name: '有新内容，点击刷新' })).not.toBeInTheDocument();
});

it('preserves current cards when pagination fails and offers retry', async () => {
  const list = vi
    .fn<CaptureApi['list']>()
    .mockResolvedValueOnce({ items: [captureFixture()], nextCursor: 'next' })
    .mockRejectedValue(new Error('暂时离线'));
  setup({ list });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('暂时离线'));
  expect(screen.getByRole('link', { name: '打开卡片：站点标题' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '重试加载更多' })).toBeInTheDocument();
});

it('does not insert local arrivals while the user is reading below the top or filtering', async () => {
  const { unmount } = setup({ list: async () => ({ items: [captureFixture()], nextCursor: null }) });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(300);
  act(() => notifyCaptureCreated(captureFixture({ id: 'local', displayTitle: '新内容' })));
  expect(screen.queryByRole('link', { name: '打开卡片：新内容' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '有新内容，点击刷新' })).toBeInTheDocument();
  vi.restoreAllMocks();
  unmount();
  setup({ list: async () => ({ items: [captureFixture()], nextCursor: null }) }, { query: '站点' });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  act(() => notifyCaptureCreated(captureFixture({ id: 'local', displayTitle: '新内容' })));
  expect(screen.queryByRole('link', { name: '打开卡片：新内容' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '有新内容，点击刷新' })).toBeInTheDocument();
});

it('detects external arrivals on focus and enriches existing previews without moving cards', async () => {
  const original = captureFixture({ previewStatus: 'pending', displayTitle: '原始链接' });
  const list = vi
    .fn<CaptureApi['list']>()
    .mockResolvedValueOnce({ items: [original], nextCursor: null })
    .mockResolvedValue({
      items: [captureFixture({ id: 'remote', displayTitle: '手机收藏' }), captureFixture({ revision: 2 })],
      nextCursor: null,
    });
  setup({ list });
  await screen.findByRole('link', { name: '打开卡片：原始链接' });
  fireEvent.focus(window);
  await screen.findByRole('button', { name: '有新内容，点击刷新' });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.queryByRole('link', { name: '打开卡片：手机收藏' })).not.toBeInTheDocument();
});

it('keeps the collection update region mounted before and after external arrivals', async () => {
  setup({ list: async () => ({ items: [captureFixture()], nextCursor: null }) });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  const updateRegion = screen.getByRole('status', { name: '收集更新' });
  expect(screen.getByText('最近收集')).toBeInTheDocument();
  act(() => notifyCaptureCreated());
  expect(screen.getByRole('status', { name: '收集更新' })).toBe(updateRegion);
  expect(updateRegion).toContainElement(screen.getByRole('button', { name: '有新内容，点击刷新' }));
});
