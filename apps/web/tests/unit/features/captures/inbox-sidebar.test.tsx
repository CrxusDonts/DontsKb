import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { InboxSidebar } from '../../../../src/features/captures/listing/inbox-sidebar';
import {
  type CaptureFilterState,
  searchFromFilters,
} from '../../../../src/features/captures/listing/capture-filter-model';

it('navigates through the guard and keeps kind and source single selected', async () => {
  const navigate = vi.fn();
  const guard = vi.fn().mockResolvedValue(false);
  function Demo() {
    const [filters, setFilters] = useState<CaptureFilterState>({ state: 'pending', trashed: false });
    return (
      <InboxSidebar
        filters={filters}
        api={{
          list: async ({ organizationState }) => ({
            items: [],
            nextCursor: null,
            total: organizationState === 'pending' ? 12 : organizationState === 'organized' ? 48 : 9,
          }),
        }}
        onFiltersChange={async next => {
          if (await guard()) {
            navigate(searchFromFilters(next));
            setFilters(next);
          }
        }}
      />
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Demo />
    </QueryClientProvider>,
  );
  await screen.findByText('48');
  expect(screen.getByRole('button', { name: '未整理 12' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('button', { name: '已整理 48' }));
  await waitFor(() => expect(guard).toHaveBeenCalledTimes(1));
  expect(navigate).not.toHaveBeenCalled();
  guard.mockResolvedValue(true);
  fireEvent.click(screen.getByRole('button', { name: '已整理 48' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ organizationState: 'organized' }));
  const kinds = within(screen.getByRole('radiogroup', { name: '按种类筛选' }));
  fireEvent.click(kinds.getByRole('radio', { name: '链接' }));
  await waitFor(() => expect(kinds.getByRole('radio', { name: '链接' })).toHaveAttribute('aria-checked', 'true'));
  expect(kinds.getByRole('radio', { name: '全部' })).toHaveAttribute('aria-checked', 'false');
  const sources = within(screen.getByRole('radiogroup', { name: '按来源筛选' }));
  fireEvent.click(sources.getByRole('radio', { name: 'Agent' }));
  await waitFor(() => expect(sources.getByRole('radio', { name: 'Agent' })).toHaveAttribute('aria-checked', 'true'));
  fireEvent.click(screen.getByRole('button', { name: '收集回收站' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '收集回收站' })).toHaveAttribute('aria-current', 'page'),
  );
});
