import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { TrashDialog, type TrashDialogApi } from '../../../../src/features/trash/trash-dialog';

function renderDialog(api: TrashDialogApi, onClose = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrashDialog open api={api} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

it('shows trashed hierarchy and restores with the listed revision without permanent-delete controls', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce([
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
    ])
    .mockResolvedValueOnce([]);
  const restore = vi.fn(async () => ({ revision: 4 }));
  renderDialog({ list, restore });

  expect(await screen.findByRole('heading', { name: '回收站' })).toBeVisible();
  expect(screen.getByText('子页面').closest('li')).toHaveAttribute('data-depth', '1');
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
    list: async () => [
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
    ],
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
    list: async () => [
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
    ],
    restore: vi.fn(),
  });
  const close = await screen.findByRole('button', { name: '关闭' });
  close.focus();

  await userEvent.tab({ shift: true });

  expect(screen.getByRole('button', { name: '恢复页面' })).toHaveFocus();
});
