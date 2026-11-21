import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CaptureSidebar } from '../../../../src/features/captures/listing/capture-sidebar';
import { captureApiMock } from './capture-fixture';

it('renders the 5 v2 views, 4 kinds and active tag cloud without unread red badges', async () => {
  const api = captureApiMock({
    getStats: vi.fn(async () => ({ total: 18, pinned: 2, archived: 6, trashed: 1 })),
    listTags: vi.fn(async () => [
      { name: '架构', count: 4 },
      { name: '阅读', count: 7 },
    ]),
  });
  const onFiltersChange = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureSidebar api={api} filters={{ view: 'all' }} onFiltersChange={onFiltersChange} />
    </QueryClientProvider>,
  );

  expect(screen.getByRole('button', { name: /全部收藏/ })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: /星标置顶/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /随便看看/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /已归档/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /收集回收站/ })).toBeVisible();
  expect(screen.queryByText(/待整理/)).not.toBeInTheDocument();

  expect(await screen.findByRole('button', { name: /阅读/ })).toBeVisible();
  expect(screen.getByRole('button', { name: '想法' })).toBeVisible();
  expect(screen.getByRole('button', { name: '链接' })).toBeVisible();
  expect(screen.getByRole('button', { name: '摘录' })).toBeVisible();
  expect(screen.getByRole('button', { name: '图片' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: /随便看看/ }));
  expect(onFiltersChange).toHaveBeenCalledWith({ view: 'random' });

  fireEvent.click(screen.getByRole('button', { name: '图片' }));
  expect(onFiltersChange).toHaveBeenCalledWith({ view: 'all', kind: 'image' });

  fireEvent.click(screen.getByRole('button', { name: /架构/ }));
  expect(onFiltersChange).toHaveBeenCalledWith({ view: 'all', tag: '架构' });
});
