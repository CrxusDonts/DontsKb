import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../../../../src/app/query-keys';
import {
  ImportDialog,
  ImportOutcomeUnknownError,
  type WorkspaceImportApi,
} from '../../../../src/features/imports/import-dialog';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';
import { deferred } from '../../../support/deferred';

afterEach(() => act(clearNotifications));

function renderDialog(api: WorkspaceImportApi, onClose = vi.fn(), onImported = vi.fn()) {
  const queryClient = new QueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ImportDialog open api={api} onClose={onClose} onImported={onImported} />
    </QueryClientProvider>,
  );
  return { onClose, onImported, queryClient, unmount: view.unmount };
}

function choose(files: File[]) {
  fireEvent.change(screen.getByLabelText('选择 Markdown 或 ZIP 文件'), { target: { files } });
}

it('previews hierarchy, tags, asset count and warnings before an explicit import confirmation', async () => {
  const files = [
    new File(['# Parent'], 'parent.md', { type: 'text/markdown' }),
    new File(['# Child'], 'child.md', { type: 'text/markdown' }),
  ];
  const preview = vi.fn(async () => ({
    documents: [{ path: 'notes/child.md', title: '子页面', parentPath: 'notes', tags: ['项目'] }],
    assetCount: 2,
    warnings: [
      { path: 'notes/child.md', code: 'duplicate_title', desc: '与现有页面重名，将创建新页面。' },
      { path: 'notes/child.md', code: 'block_link_downgrade', desc: '块定位会降级为页面链接。' },
    ],
  }));
  const importWorkspace = vi.fn(async () => ({
    documents: [{ id: 'new-1', title: '子页面', path: 'notes/child.md' }],
    warnings: [],
  }));
  const { onImported } = renderDialog({ preview, importWorkspace });
  choose(files);

  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  expect(await screen.findByRole('tree', { name: '导入页面预览' })).toHaveTextContent('notes/child.md');
  expect(screen.getByText('2 个附件')).toBeVisible();
  expect(screen.getByText('项目')).toBeVisible();
  expect(screen.getByText(/与现有页面重名/)).toBeVisible();
  expect(screen.getByText(/块定位会降级/)).toBeVisible();
  expect(importWorkspace).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: '确认导入' }));
  await waitFor(() => expect(importWorkspace).toHaveBeenCalledWith(files));
  expect(onImported).toHaveBeenCalledWith([{ id: 'new-1', title: '子页面', path: 'notes/child.md' }]);
});

it('rejects mixed ZIP/Markdown selection and input over 6 MiB before preview transport', async () => {
  const preview = vi.fn();
  renderDialog({ preview, importWorkspace: vi.fn() });
  choose([new File(['zip'], 'notes.zip'), new File(['md'], 'note.md')]);
  expect(screen.getByRole('alert')).toHaveTextContent('一份 ZIP，或多份 Markdown');
  expect(preview).not.toHaveBeenCalled();

  choose([new File([new Uint8Array(6 * 1024 * 1024 + 1)], 'large.md')]);
  expect(screen.getByRole('alert')).toHaveTextContent('6 MiB');
  expect(preview).not.toHaveBeenCalled();

  choose(Array.from({ length: 101 }, (_, index) => new File(['md'], `${index}.md`)));
  expect(screen.getByRole('alert')).toHaveTextContent('100');
  expect(preview).not.toHaveBeenCalled();
});

it('guards duplicate preview and commit requests while preserving errors', async () => {
  let resolvePreview!: (value: { documents: []; assetCount: number; warnings: [] }) => void;
  const preview = vi.fn(
    () =>
      new Promise<{ documents: []; assetCount: number; warnings: [] }>(resolve => {
        resolvePreview = resolve;
      }),
  );
  const importWorkspace = vi.fn(async () => {
    throw new Error('导入内容无效。');
  });
  renderDialog({ preview, importWorkspace });
  choose([new File(['# Note'], 'note.md')]);
  const previewButton = screen.getByRole('button', { name: '预览导入' });

  await act(async () => {
    previewButton.click();
    previewButton.click();
  });
  expect(preview).toHaveBeenCalledTimes(1);
  resolvePreview({ documents: [], assetCount: 0, warnings: [] });
  await screen.findByRole('button', { name: '确认导入' });
  await userEvent.click(screen.getByRole('button', { name: '确认导入' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('导入内容无效');
  expect(screen.getByRole('button', { name: '确认导入' })).toBeEnabled();
});

it('does not retry an uncertain commit and tells the user to verify the workspace', async () => {
  const importWorkspace = vi.fn(async () => {
    throw new ImportOutcomeUnknownError();
  });
  const { queryClient } = renderDialog({
    preview: async () => ({
      documents: [{ path: 'note.md', title: 'Note', parentPath: null, tags: [] }],
      assetCount: 0,
      warnings: [],
    }),
    importWorkspace,
  });
  const affectedQueries = [
    ['document-tree'],
    ['document-search', 'note'],
    ['workspace-tags'],
    ['document-tags', 'existing-document'],
    ['document-backlinks', 'existing-document'],
  ] as const;
  affectedQueries.forEach(queryKey => queryClient.setQueryData(queryKey, ['stale']));
  choose([new File(['# Note'], 'note.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('请核对导入状态');
  expect(importWorkspace).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: '确认导入' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '预览导入' })).toBeEnabled();
  affectedQueries.forEach(queryKey => expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true));
});

it('keeps focus inside the dialog while an import commit is pending', async () => {
  const commit = deferred<{ documents: []; warnings: [] }>();
  renderDialog({
    preview: async () => ({ documents: [], assetCount: 0, warnings: [] }),
    importWorkspace: () => commit.promise,
  });
  choose([new File(['# Note'], 'note.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));

  const dialog = screen.getByRole('dialog', { name: '导入 Markdown 与 HTML' });
  expect(dialog).toHaveFocus();
  await userEvent.tab();
  expect(dialog).toHaveFocus();
  commit.resolve({ documents: [], warnings: [] });
});

it('focuses file selection and contains reverse tab navigation inside the dialog', async () => {
  renderDialog({ preview: vi.fn(), importWorkspace: vi.fn() });
  const picker = screen.getByRole('button', { name: '选择文件' });
  expect(picker).toHaveFocus();
  expect(screen.getByLabelText('选择 Markdown 或 ZIP 文件')).not.toBeVisible();

  await userEvent.tab({ shift: true });

  expect(screen.getByRole('button', { name: '取消' })).toHaveFocus();
});

it('does not abort an active preview when a parent rerenders with a new close callback', async () => {
  let signal: AbortSignal | undefined;
  let resolve!: (value: { documents: []; assetCount: number; warnings: [] }) => void;
  const preview = vi.fn((_files: readonly File[], requestSignal?: AbortSignal) => {
    signal = requestSignal;
    return new Promise<{ documents: []; assetCount: number; warnings: [] }>(done => {
      resolve = done;
    });
  });
  const api = { preview, importWorkspace: vi.fn() };
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <ImportDialog open api={api} onClose={() => {}} />
    </QueryClientProvider>,
  );
  choose([new File(['# Note'], 'note.md')]);
  fireEvent.click(screen.getByRole('button', { name: '预览导入' }));

  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ImportDialog open api={api} onClose={() => {}} />
    </QueryClientProvider>,
  );
  expect(signal?.aborted).toBe(false);
  resolve({ documents: [], assetCount: 0, warnings: [] });
  await waitFor(() => expect(screen.getByText('0 个页面')).toBeVisible());
});

it('ignores a late preview response after the selected files change', async () => {
  let resolve!: (value: {
    documents: [{ path: string; title: string; parentPath: null; tags: [] }];
    assetCount: number;
    warnings: [];
  }) => void;
  const preview = vi.fn(
    () =>
      new Promise<{
        documents: [{ path: string; title: string; parentPath: null; tags: [] }];
        assetCount: number;
        warnings: [];
      }>(done => {
        resolve = done;
      }),
  );
  renderDialog({ preview, importWorkspace: vi.fn() });
  choose([new File(['# Old'], 'old.md')]);
  fireEvent.click(screen.getByRole('button', { name: '预览导入' }));
  choose([new File(['# New'], 'new.md')]);
  resolve({ documents: [{ path: 'old.md', title: 'Old', parentPath: null, tags: [] }], assetCount: 0, warnings: [] });

  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.queryByText('Old')).not.toBeInTheDocument();
});

it('starts with an empty selection after a successful import closes and the dialog reopens', async () => {
  const file = new File(['# Note'], 'note.md');
  const api: WorkspaceImportApi = {
    preview: async () => ({
      documents: [{ path: 'note.md', title: 'Note', parentPath: null, tags: [] }],
      assetCount: 0,
      warnings: [],
    }),
    importWorkspace: async () => ({ documents: [{ id: 'doc', title: 'Note', path: 'note.md' }], warnings: [] }),
  };
  function Harness() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          打开导入
        </button>
        {open ? <ImportDialog open api={api} onClose={() => setOpen(false)} /> : null}
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness />
    </QueryClientProvider>,
  );
  choose([file]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '导入 Markdown 与 HTML' })).not.toBeInTheDocument());

  await userEvent.click(screen.getByRole('button', { name: '打开导入' }));

  expect(screen.queryByText('已选择 1 个文件')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '确认导入' })).not.toBeInTheDocument();
});

it('retries only local finalization after a confirmed import and reports the receipt count', async () => {
  const api = {
    preview: vi.fn(async () => ({
      documents: [{ path: 'one.md', title: 'One', parentPath: null, tags: [] }],
      assetCount: 0,
      warnings: [],
    })),
    importWorkspace: vi.fn(async () => ({ documents: [{ id: 'new', title: 'One', path: 'one.md' }], warnings: [] })),
  };
  const { queryClient, onImported } = renderDialog(api);
  render(<NotificationViewport />);
  choose([new File(['# One'], 'one.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await screen.findByRole('tree', { name: '导入页面预览' });
  vi.spyOn(queryClient, 'invalidateQueries').mockRejectedValueOnce(new Error('refresh failed'));
  await userEvent.click(screen.getByRole('button', { name: '确认导入' }));
  await screen.findByRole('button', { name: '重试刷新' });
  expect(api.importWorkspace).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: '重试刷新' }));
  await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
  expect(api.importWorkspace).toHaveBeenCalledTimes(1);
  expect(screen.getByText('已导入 1 个页面。')).toBeVisible();
});
it('keeps an unknown import outcome persistent without offering another write', async () => {
  const api = {
    preview: vi.fn(async () => ({ documents: [], assetCount: 0, warnings: [] })),
    importWorkspace: vi.fn(async () => {
      throw new ImportOutcomeUnknownError();
    }),
  };
  renderDialog(api);
  render(<NotificationViewport />);
  choose([new File(['# One'], 'one.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await screen.findByRole('button', { name: '确认导入' });
  await userEvent.click(screen.getByRole('button', { name: '确认导入' }));
  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
  expect(screen.queryByRole('button', { name: '重试导入' })).not.toBeInTheDocument();
  expect(api.importWorkspace).toHaveBeenCalledTimes(1);
});

it('clears the preview error after safe read-only retry without importing any pages', async () => {
  const preview = vi
    .fn()
    .mockRejectedValueOnce(new Error('预览暂时不可用。'))
    .mockResolvedValueOnce({
      documents: [{ path: 'note.md', title: 'Note', parentPath: null, tags: [] }],
      assetCount: 0,
      warnings: [],
    });
  const importWorkspace = vi.fn();
  renderDialog({ preview, importWorkspace });
  render(<NotificationViewport />);
  choose([new File(['# Note'], 'note.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '重试预览' }));
  expect(await screen.findByRole('button', { name: '确认导入' })).toBeEnabled();
  expect(screen.queryByText('预览暂时不可用。')).not.toBeInTheDocument();
  expect(preview).toHaveBeenCalledTimes(2);
  expect(importWorkspace).not.toHaveBeenCalled();
});

it('does not recreate cleared notifications when an import completes after its session UI unmounts', async () => {
  const gate = deferred<{ documents: []; warnings: [] }>();
  const { unmount, onImported } = renderDialog({
    preview: async () => ({ documents: [], assetCount: 0, warnings: [] }),
    importWorkspace: () => gate.promise,
  });
  render(<NotificationViewport />);
  choose([new File(['# One'], 'one.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));
  unmount();
  act(clearNotifications);
  await act(async () => gate.resolve({ documents: [], warnings: [] }));
  expect(screen.queryByText('已导入 0 个页面。')).not.toBeInTheDocument();
  expect(onImported).not.toHaveBeenCalled();
});

it('does not publish an uncertain import error when the session unmounts during cache inspection', async () => {
  const inspection = deferred<void>();
  const { unmount, queryClient } = renderDialog({
    preview: async () => ({ documents: [], assetCount: 0, warnings: [] }),
    importWorkspace: async () => {
      throw new ImportOutcomeUnknownError();
    },
  });
  render(<NotificationViewport />);
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(() => inspection.promise);
  choose([new File(['# One'], 'one.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));
  await waitFor(() =>
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.documents.allDocsRoot }, { throwOnError: true }),
  );
  unmount();
  act(clearNotifications);
  await act(async () => inspection.resolve());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('aborts an unmounted preview and ignores its late failure without restoring notifications', async () => {
  const gate = deferred<{ documents: []; assetCount: number; warnings: [] }>();
  let signal: AbortSignal | undefined;
  const { unmount } = renderDialog({
    preview: async (_files, previewSignal) => {
      signal = previewSignal;
      return gate.promise;
    },
    importWorkspace: vi.fn(),
  });
  render(<NotificationViewport />);
  choose([new File(['# One'], 'one.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  unmount();
  expect(signal?.aborted).toBe(true);
  act(clearNotifications);
  await act(async () => gate.reject(new Error('迟到的预览失败。')));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows the chosen filenames and allows choosing the same file again to invalidate a stale preview', async () => {
  const file = new File(['# Note'], 'note.md', { type: 'text/markdown' });
  const preview = vi.fn(async () => ({ documents: [], assetCount: 0, warnings: [] }));
  renderDialog({ preview, importWorkspace: vi.fn() });
  const input = screen.getByLabelText('选择 Markdown 或 ZIP 文件') as HTMLInputElement;
  await userEvent.upload(input, file);
  expect(screen.getByText('note.md')).toBeVisible();
  expect(input.value).toBe('');
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  expect(await screen.findByRole('button', { name: '确认导入' })).toBeEnabled();
  await userEvent.upload(input, file);
  expect(screen.queryByRole('button', { name: '确认导入' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
});

it('recovers a completed durable import without resubmitting files and updates the existing workspace UI', async () => {
  const importWorkspace = vi.fn();
  const recover = vi.fn(async () => ({
    documents: [{ id: 'recovered', title: '已创建页面', path: 'note.md' }],
    warnings: [],
  }));
  const onClose = vi.fn();
  const onImported = vi.fn();
  renderDialog(
    { preview: vi.fn(), importWorkspace, pendingOperation: () => 'operation', recover },
    onClose,
    onImported,
  );
  await userEvent.click(await screen.findByRole('button', { name: '核对导入结果' }));
  await waitFor(() =>
    expect(onImported).toHaveBeenCalledWith([{ id: 'recovered', title: '已创建页面', path: 'note.md' }]),
  );
  expect(onClose).toHaveBeenCalledOnce();
  expect(importWorkspace).not.toHaveBeenCalled();
  expect(recover).toHaveBeenCalledOnce();
});
