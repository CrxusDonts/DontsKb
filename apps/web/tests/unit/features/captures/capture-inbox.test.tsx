import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { type CaptureApi, captureKeys, notifyCaptureCreated } from '../../../../src/features/captures/capture-api';
import { CaptureInbox, type CaptureInboxProps } from '../../../../src/features/captures/capture-inbox';
import { captureFixture } from './capture-fixture';

function setup(api: CaptureApi, filters = {}, workbench?: CaptureInboxProps['workbench']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onFiltersChange = vi.fn();
  const onCollect = vi.fn();
  const result = render(
    <QueryClientProvider client={client}>
      <CaptureInbox
        api={api}
        filters={filters}
        workbench={workbench}
        onFiltersChange={onFiltersChange}
        onCollect={onCollect}
      />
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

it('places collection creation in the heading and clears each active filter independently', async () => {
  const filters = { query: '设计', kind: 'link' as const, source: 'extension' as const, trashed: true };
  const view = setup({ list: async () => ({ items: [], nextCursor: null }) }, filters);
  const heading = view.container.querySelector('.capture-list-heading');
  expect(heading).toHaveTextContent('收集回收站');
  expect(heading).toContainElement(screen.getByRole('button', { name: '新建收集' }));

  fireEvent.click(await screen.findByRole('button', { name: '类型：链接' }));

  expect(view.onFiltersChange).toHaveBeenCalledWith({ query: '设计', source: 'extension', trashed: true });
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
  expect(screen.queryByRole('heading', { name: '最近收集' })).not.toBeInTheDocument();
  act(() => notifyCaptureCreated());
  expect(screen.getByRole('status', { name: '收集更新' })).toBe(updateRegion);
  expect(updateRegion).toContainElement(screen.getByRole('button', { name: '有新内容，点击刷新' }));
});

it.each([{ remote: [] }, { remote: [captureFixture({ id: 'replacement', displayTitle: '替代匹配' })] }])(
  'notifies remote removal/filter loss without mutating loaded members until refresh (%j)',
  async ({ remote }) => {
    const first = captureFixture();
    const second = captureFixture({ id: 'page-two', displayTitle: '第二页' });
    const list = vi
      .fn<CaptureApi['list']>()
      .mockResolvedValueOnce({ items: [first], nextCursor: 'page2' })
      .mockResolvedValueOnce({ items: [second], nextCursor: null });
    const { client } = setup({ list }, { query: '原筛选' });
    await screen.findByRole('link', { name: '打开卡片：站点标题' });
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    await screen.findByRole('link', { name: '打开卡片：第二页' });
    list.mockResolvedValue({ items: remote, nextCursor: null });
    fireEvent.focus(window);
    await screen.findByRole('button', { name: '内容有更新，点击刷新' });
    expect(screen.getByRole('link', { name: '打开卡片：站点标题' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '打开卡片：第二页' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '内容有更新，点击刷新' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: '打开卡片：站点标题' })).not.toBeInTheDocument());
    expect(client.getQueryData(captureKeys.list({ query: '原筛选' }))).toMatchObject({
      pageParams: [undefined],
      pages: [{ items: remote }],
    });
  },
);

it('classifies a full-page prefix insertion as new content rather than removed membership', async () => {
  const originals = Array.from({ length: 20 }, (_, index) => captureFixture({ id: `old-${index}` }));
  const list = vi
    .fn<CaptureApi['list']>()
    .mockResolvedValueOnce({ items: originals, nextCursor: 'next' })
    .mockResolvedValue({ items: [captureFixture({ id: 'new' }), ...originals.slice(0, 19)], nextCursor: 'next' });
  setup({ list });
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(20));
  fireEvent.focus(window);
  await screen.findByRole('button', { name: '有新内容，点击刷新' });
  expect(screen.queryByRole('button', { name: '内容有更新，点击刷新' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(20);
});

it('enriches a preview-only change without a membership notice', async () => {
  const list = vi
    .fn<CaptureApi['list']>()
    .mockResolvedValueOnce({ items: [captureFixture({ previewStatus: 'pending' })], nextCursor: null })
    .mockResolvedValue({ items: [captureFixture({ revision: 2, displayTitle: '预览已完成' })], nextCursor: null });
  setup({ list });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  fireEvent.focus(window);
  await screen.findByRole('link', { name: '打开卡片：预览已完成' });
  expect(screen.queryByRole('button', { name: /点击刷新/ })).not.toBeInTheDocument();
});

it('does not carry a pending membership probe or notice across filter changes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let resolveProbe!: (page: Awaited<ReturnType<CaptureApi['list']>>) => void;
  let calls = 0;
  const api: CaptureApi = {
    list: async filters => {
      if (filters.query === 'new')
        return { items: [captureFixture({ id: 'new-filter', displayTitle: '新筛选卡片' })], nextCursor: null };
      calls++;
      if (calls === 1) return { items: [captureFixture()], nextCursor: null };
      return new Promise(resolve => {
        resolveProbe = resolve;
      });
    },
  };
  const tree = (query: string) => (
    <QueryClientProvider client={client}>
      <CaptureInbox api={api} filters={{ query }} onFiltersChange={() => {}} onCollect={() => {}} />
    </QueryClientProvider>
  );
  const view = render(tree('old'));
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  fireEvent.focus(window);
  view.rerender(tree('new'));
  await screen.findByRole('link', { name: '打开卡片：新筛选卡片' });
  await act(async () => resolveProbe({ items: [], nextCursor: null }));
  expect(screen.queryByRole('button', { name: /点击刷新/ })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: '打开卡片：新筛选卡片' })).toBeInTheDocument();
});

it('keeps the filter controls open while choosing a portalled type option', async () => {
  const view = setup({ list: async () => ({ items: [], nextCursor: null }) }, { source: 'extension' });
  await screen.findByText('没有找到匹配的卡片');
  fireEvent.click(screen.getByRole('button', { name: '筛选（已启用）' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: '内容类型' }), { key: 'ArrowDown' });
  const option = await screen.findByRole('option', { name: '链接' });
  fireEvent.pointerDown(option);
  expect(screen.getByLabelText('收集筛选')).toBeInTheDocument();
  fireEvent.click(option);
  expect(view.onFiltersChange).toHaveBeenCalledWith({ source: 'extension', kind: 'link' });
});

it('requests unorganized membership from the server and never supplements cards with detail reads', async () => {
  const get = vi.fn().mockRejectedValue(new Error('No N+1 detail reads'));
  const list = vi.fn<CaptureApi['list']>().mockResolvedValue({
    items: [
      captureFixture({
        organization: { linkedDocumentCount: 0, generatedDocumentCount: 0, trashedDocumentCount: 1 },
      }),
    ],
    nextCursor: 'next',
  });
  const api = { list, get };
  const view = setup(api, { unorganized: true });
  await screen.findByText('关联页面已回收');
  expect(list.mock.calls[0]?.[0]).toEqual({ unorganized: true, limit: 20 });
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(list.mock.calls[1]?.[0]).toMatchObject({ unorganized: true, cursor: 'next' });
  expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '只看未整理' }));
  expect(view.onFiltersChange).toHaveBeenCalledWith({ unorganized: false });
});

it('keeps unorganized in independent cache keys and identifies the server-filtered empty state', async () => {
  expect(captureKeys.list({ unorganized: true })).not.toEqual(captureKeys.list({}));
  const view = setup({ list: async () => ({ items: [], nextCursor: null }) }, { unorganized: true });
  await screen.findByText('没有未整理的卡片');
  fireEvent.click(screen.getByRole('button', { name: '查看全部卡片' }));
  expect(view.onFiltersChange).toHaveBeenCalledWith({ unorganized: false });
});

it('preserves unknown legacy status without issuing a detail request', async () => {
  const get = vi.fn().mockRejectedValue(new Error('No detail reads'));
  const api = { list: async () => ({ items: [captureFixture()], nextCursor: null }), get };
  setup(api);
  await screen.findByText('整理状态待确认');
  expect(get).not.toHaveBeenCalled();
});

it('explains unmatched workbench filters and clears them without leaving the current organization state', async () => {
  const filters = {
    query: '找不到',
    kind: 'image' as const,
    source: 'cli' as const,
    organizationState: 'pending' as const,
  };
  const view = setup({ list: async () => ({ items: [], nextCursor: null }) }, filters, {
    disabled: false,
    checked: [],
    activeId: null,
    toggle: vi.fn(),
    inspect: vi.fn(),
    onItems: vi.fn(),
  });
  await screen.findByText('没有找到匹配的卡片');
  expect(screen.queryByText('没有未整理的卡片')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
  expect(view.onFiltersChange).toHaveBeenCalledWith({ organizationState: 'pending' });
});

it.each(['organized', 'archived'] as const)(
  'returns from an empty %s workbench to unorganized cards',
  async organizationState => {
    const view = setup(
      { list: async () => ({ items: [], nextCursor: null }) },
      { organizationState },
      {
        disabled: false,
        checked: [],
        activeId: null,
        toggle: vi.fn(),
        inspect: vi.fn(),
        onItems: vi.fn(),
      },
    );
    fireEvent.click(await screen.findByRole('button', { name: '查看未整理' }));
    expect(view.onFiltersChange).toHaveBeenCalledWith({ organizationState: 'pending' });
  },
);
