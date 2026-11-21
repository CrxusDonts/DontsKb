import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TrashSettings } from '../../../../src/features/settings/trash-settings';
import { captureDetailFixture, captureFixture } from '../captures/capture-fixture';

it('restores both trash kinds inline and reports the restored items', async () => {
  const page = { id: 'page', title: '本任务页面', revision: 3, trashedAt: '2026-11-08T00:00:00Z' };
  const capture = captureFixture({ displayTitle: '本任务收集', revision: 7, trashedAt: '2026-11-08T00:00:00Z' });
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: [page], total: 1, page: 1, pageSize: 50 })
    .mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
  const captureList = vi
    .fn()
    .mockResolvedValueOnce({ items: [capture], nextCursor: null })
    .mockResolvedValue({ items: [], nextCursor: null });
  const restore = vi.fn().mockResolvedValue({ revision: 4 });
  const captureRestore = vi.fn().mockResolvedValue(captureDetailFixture({ ...capture, revision: 8, trashedAt: null }));
  const restored = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TrashSettings
        api={{ list, restore }}
        captureApi={{ list: captureList, restore: captureRestore }}
        onRestored={restored}
      />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  await userEvent.click(await screen.findByRole('button', { name: '恢复本任务页面' }));
  await waitFor(() => expect(restored).toHaveBeenCalledWith(page));
  expect(restore).toHaveBeenCalledWith('page', 3);
  expect(screen.queryByText('本任务页面')).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: '收集' }));
  await userEvent.click(await screen.findByRole('button', { name: '恢复收集本任务收集' }));
  await waitFor(() => expect(restored).toHaveBeenCalledWith(capture));
  expect(captureRestore).toHaveBeenCalledWith(capture.id);
  expect(screen.queryByText('本任务收集')).toBeNull();
});
