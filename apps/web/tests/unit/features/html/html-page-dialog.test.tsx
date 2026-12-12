import 'fake-indexeddb/auto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { HtmlPageDialog } from '../../../../src/features/html/html-page-dialog';

vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../src/features/auth/draft-account', () => ({
  getDraftAccount: vi.fn(async () => 'account-1'),
}));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

it('shows server-shaped tree nodes without workspaceId as parent destinations', async () => {
  const createDocument = vi.fn().mockResolvedValue({
    id: 'created-html-page',
    ownerId: 'account-1',
    title: '保存的页面',
    content: { type: 'doc', content: [] },
    contentSchemaVersion: 10,
    revision: 1,
    updatedAt: '2026-11-22T00:00:00Z',
  });
  const listDocumentTree = vi.fn().mockResolvedValue([
    { id: 'other', ownerId: 'account-2', title: '其他空间', parentId: null, sortOrder: '1' },
    { id: 'parent-root', title: '项目笔记', parentId: null, position: 0, sortOrder: '00000000', manualSortOrder: true },
    {
      id: 'parent-child',
      title: '前端重构',
      parentId: 'parent-root',
      position: 0,
      sortOrder: '00000000',
      manualSortOrder: true,
    },
  ]);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const onCreated = vi.fn();

  render(
    <QueryClientProvider client={queryClient}>
      <HtmlPageDialog
        workspaceId="account-1"
        api={{ createDocument, listDocumentTree }}
        assetApi={{
          upload: vi.fn().mockResolvedValue({
            id: '00000000-0000-4000-8000-000000000001',
            filename: 'page.html',
            mimeType: 'text/html',
            size: 14,
            sha256: 'hash',
            createdAt: '2026-11-22T00:00:00Z',
          }),
        }}
        onClose={onClose}
        onCreated={onCreated}
      />
    </QueryClientProvider>,
  );

  await userEvent.click(await screen.findByRole('button', { name: '粘贴代码' }));
  fireEvent.change(screen.getByLabelText('HTML 代码'), { target: { value: '<h1>报告</h1>' } });
  await userEvent.click(screen.getByRole('combobox', { name: '保存到' }));

  expect(await screen.findByRole('option', { name: '项目笔记' })).toBeVisible();
  expect(screen.queryByRole('option', { name: '其他空间' })).not.toBeInTheDocument();
  const nestedOption = await screen.findByRole('option', { name: '项目笔记 / 前端重构' });
  expect(nestedOption).toBeVisible();

  await userEvent.click(nestedOption);
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '保存的页面' } });
  fireEvent.click(screen.getByRole('button', { name: '保存并打开' }));

  await waitFor(() => expect(createDocument).toHaveBeenCalledOnce());
  expect(createDocument).toHaveBeenCalledWith(
    expect.objectContaining({
      title: '保存的页面',
      parentId: 'parent-child',
    }),
  );
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith('created-html-page'));
});
