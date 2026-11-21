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
  expect(await screen.findByText('第二张卡片')).toBeVisible();
  expect(list).toHaveBeenNthCalledWith(2, { view: 'all', cursor: 'cursor-2', limit: 24 }, expect.any(AbortSignal));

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
