import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { useState } from 'react';

import {
  ImportDialog,
  ImportOutcomeUnknownError,
  type WorkspaceImportApi,
} from '../../../../src/features/imports/import-dialog';

function deferred<T>() {
  let resolve!: (value: T) => void;
  return {
    promise: new Promise<T>(done => {
      resolve = done;
    }),
    resolve,
  };
}

function renderDialog(api: WorkspaceImportApi, onClose = vi.fn(), onImported = vi.fn()) {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <ImportDialog open api={api} onClose={onClose} onImported={onImported} />
    </QueryClientProvider>,
  );
  return { onClose, onImported, queryClient };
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
      { path: 'notes/child.md', message: '与现有页面重名，将创建新页面。' },
      { path: 'notes/child.md', message: '块定位会降级为页面链接。' },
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

it('rejects mixed ZIP/Markdown selection and input over 20 MiB before preview transport', async () => {
  const preview = vi.fn();
  renderDialog({ preview, importWorkspace: vi.fn() });
  choose([new File(['zip'], 'notes.zip'), new File(['md'], 'note.md')]);
  expect(screen.getByRole('alert')).toHaveTextContent('一份 ZIP，或多份 Markdown');
  expect(preview).not.toHaveBeenCalled();

  choose([new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'large.md')]);
  expect(screen.getByRole('alert')).toHaveTextContent('20 MiB');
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
    ['backlinks', 'existing-document'],
  ] as const;
  affectedQueries.forEach(queryKey => queryClient.setQueryData(queryKey, ['stale']));
  choose([new File(['# Note'], 'note.md')]);
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('请先在工作区中核实');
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

  const dialog = screen.getByRole('dialog', { name: '导入 Markdown' });
  expect(dialog).toHaveFocus();
  await userEvent.tab();
  expect(dialog).toHaveFocus();
  commit.resolve({ documents: [], warnings: [] });
});

it('focuses file selection and contains reverse tab navigation inside the dialog', async () => {
  renderDialog({ preview: vi.fn(), importWorkspace: vi.fn() });
  const input = screen.getByLabelText('选择 Markdown 或 ZIP 文件');
  expect(input).toHaveFocus();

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
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '导入 Markdown' })).not.toBeInTheDocument());

  await userEvent.click(screen.getByRole('button', { name: '打开导入' }));

  expect(screen.queryByText('已选择 1 个文件')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '确认导入' })).not.toBeInTheDocument();
});
