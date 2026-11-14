import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceExportApi } from '../../../../src/features/exports/export-api';
import { ExportDialog } from '../../../../src/features/exports/export-dialog';
import type { DocumentTreeItem } from '../../../../src/features/workspace/tree/document-tree';
import { configurePlatform, getPlatform } from '../../../../src/platform/runtime';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';
import { deferred } from '../../../support/deferred';

const nativeSave = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/platform/desktop', () => ({ saveDesktopFile: nativeSave }));
const browserPlatform = getPlatform();

const tree: DocumentTreeItem[] = [
  { id: 'parent', workspaceId: 'workspace-1', title: '项目', parentId: null, sortOrder: 'a', revision: 1 },
  { id: 'child', workspaceId: 'workspace-1', title: '设计', parentId: 'parent', sortOrder: 'a', revision: 1 },
  { id: 'grandchild', workspaceId: 'workspace-1', title: '草稿', parentId: 'child', sortOrder: 'a', revision: 1 },
  { id: 'other', workspaceId: 'workspace-1', title: '读书', parentId: null, sortOrder: 'b', revision: 1 },
  { id: 'foreign', workspaceId: 'workspace-2', title: '其他工作区', parentId: null, sortOrder: 'a', revision: 1 },
];

const blobUrls = new Set<string>();

beforeEach(() => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn(() => {
        const url = `blob:selection-${blobUrls.size}`;
        blobUrls.add(url);
        return url;
      }),
      revokeObjectURL: vi.fn((url: string) => {
        blobUrls.delete(url);
      }),
    }),
  );
});

afterEach(() => {
  clearNotifications();
  configurePlatform(browserPlatform);
  nativeSave.mockReset();
  cleanup();
  blobUrls.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderDialog({
  items = tree,
  exportApi = { download: vi.fn() },
  listError,
  beforeExport,
  onClose = vi.fn(),
  onExported,
}: {
  items?: readonly DocumentTreeItem[];
  exportApi?: WorkspaceExportApi;
  listError?: Error;
  beforeExport?: () => Promise<void>;
  onClose?: () => void;
  onExported?: (count: number) => void;
} = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const treeApi = {
    listDocumentTree:
      listError === undefined
        ? vi.fn(async () => items)
        : vi.fn(async () => {
            throw listError;
          }),
  };
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <ExportDialog
          api={exportApi}
          treeApi={treeApi}
          workspaceId="workspace-1"
          beforeExport={beforeExport}
          onClose={onClose}
          onExported={onExported}
        />
      </QueryClientProvider>,
    ),
    treeApi,
    exportApi,
    onClose,
  };
}

describe('ExportDialog', () => {
  it('returns keyboard focus to the opener after closing', async () => {
    const opener = document.createElement('button');
    opener.textContent = '选择要导出的页面';
    document.body.append(opener);
    opener.focus();
    const dialog = renderDialog();
    await screen.findByRole('checkbox', { name: '项目' });
    expect(screen.getByRole('searchbox', { name: '搜索页面' })).toHaveFocus();
    dialog.unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('keeps desktop export open after native cancellation and succeeds on retry', async () => {
    configurePlatform({ ...browserPlatform, kind: 'desktop' });
    nativeSave.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onExported = vi.fn();
    const blob = new Blob(['archive']);
    renderDialog({
      exportApi: { download: vi.fn().mockResolvedValue({ blob, filename: 'export.zip' }) },
      onClose,
      onExported,
    });
    await user.click(await screen.findByRole('checkbox', { name: '项目' }));
    await user.click(screen.getByRole('button', { name: '下载 ZIP' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '下载 ZIP' })).toBeEnabled());
    expect(nativeSave).toHaveBeenCalledWith(blob, 'export.zip');
    expect(onClose).not.toHaveBeenCalled();
    expect(onExported).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: '项目' })).toBeChecked();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '下载 ZIP' }));
    await waitFor(() => expect(onExported).toHaveBeenCalledWith(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('starts empty and keeps hidden selections while filtering titles and paths', async () => {
    const user = userEvent.setup();
    renderDialog();

    const search = await screen.findByRole('searchbox', { name: '搜索页面' });
    expect(search).toHaveFocus();
    expect(screen.getByRole('button', { name: '下载 ZIP' })).toBeDisabled();
    expect(screen.getByText('已选择 0 个页面，将导出 0 个页面')).toBeVisible();

    await user.click(await screen.findByRole('checkbox', { name: '项目 / 设计' }));
    expect(screen.getByText('已选择 1 个页面，将导出 1 个页面')).toBeVisible();

    await user.type(search, '读书');
    expect(screen.queryByRole('checkbox', { name: '项目 / 设计' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '读书' })).toBeVisible();
    expect(screen.getByText('已选择 1 个页面，将导出 1 个页面')).toBeVisible();

    await user.clear(search);
    expect(screen.getByRole('checkbox', { name: '项目 / 设计' })).toBeChecked();
    expect(screen.queryByText('其他工作区')).not.toBeInTheDocument();
  });

  it('defaults descendants off and deduplicates overlapping parent and child scopes', async () => {
    const user = userEvent.setup();
    renderDialog();
    await screen.findByRole('checkbox', { name: '项目' });

    const descendants = screen.getByRole('checkbox', { name: '包含子页面' });
    expect(descendants).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: '项目' }));
    await user.click(screen.getByRole('checkbox', { name: '项目 / 设计' }));
    expect(screen.getByText('已选择 2 个页面，将导出 2 个页面')).toBeVisible();

    await user.click(descendants);
    expect(screen.getByText('已选择 2 个页面，将导出 3 个页面')).toBeVisible();
  });

  it('labels untitled pages instead of leaving an empty row', async () => {
    renderDialog({
      items: [
        { id: 'blank', workspaceId: 'workspace-1', title: '  ', parentId: null, sortOrder: 'a', revision: 1 },
        {
          id: 'blank-child',
          workspaceId: 'workspace-1',
          title: '子页',
          parentId: 'blank',
          sortOrder: 'a',
          revision: 1,
        },
      ],
    });
    expect(await screen.findByRole('checkbox', { name: '未命名页面' })).toBeVisible();
    expect(screen.getByRole('checkbox', { name: '未命名页面 / 子页' })).toBeVisible();
  });

  it('blocks a descendant selection whose effective count exceeds 100', async () => {
    const user = userEvent.setup();
    const manyItems: DocumentTreeItem[] = [
      { id: 'root', workspaceId: 'workspace-1', title: '根页面', parentId: null, sortOrder: 'a', revision: 1 },
      ...Array.from({ length: 100 }, (_, index) => ({
        id: `child-${index}`,
        workspaceId: 'workspace-1',
        title: `子页面 ${index}`,
        parentId: 'root',
        sortOrder: String(index).padStart(3, '0'),
        revision: 1,
      })),
    ];
    renderDialog({ items: manyItems });
    await user.click(await screen.findByRole('checkbox', { name: '根页面' }));
    await user.click(screen.getByRole('checkbox', { name: '包含子页面' }));

    expect(screen.getByRole('alert')).toHaveTextContent('实际会导出 101 个页面，超过 100 个上限');
    expect(screen.getByRole('button', { name: '下载 ZIP' })).toBeDisabled();
  });

  it('blocks export when the active page tree cannot be loaded', async () => {
    const download = vi.fn();
    const { treeApi } = renderDialog({ exportApi: { download }, listError: new Error('offline') });

    expect(await screen.findByRole('alert')).toHaveTextContent('无法加载页面列表，请重试');
    expect(screen.getByRole('button', { name: '下载 ZIP' })).toBeDisabled();
    expect(download).not.toHaveBeenCalled();
    treeApi.listDocumentTree.mockResolvedValueOnce(tree);
    await userEvent.click(screen.getByRole('button', { name: '重试加载页面' }));
    expect(await screen.findByRole('checkbox', { name: '项目' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('flushes before one request, submits direct IDs and reports the effective count', async () => {
    const gate = deferred<void>();
    const beforeExport = vi.fn(() => gate.promise);
    const download = vi.fn(async () => ({ filename: 'selected.zip', blob: new Blob(['zip']) }));
    const onExported = vi.fn();
    const user = userEvent.setup();
    renderDialog({ exportApi: { download }, beforeExport, onExported });
    await user.click(await screen.findByRole('checkbox', { name: '项目' }));
    await user.click(screen.getByRole('checkbox', { name: '包含子页面' }));

    const submit = screen.getByRole('button', { name: '下载 ZIP' });
    await act(async () => {
      submit.click();
      submit.click();
    });
    expect(beforeExport).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '导出 Markdown 与附件' })).toHaveFocus();

    gate.resolve();
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        {
          documentIds: ['parent'],
          includeDescendants: true,
        },
        expect.any(AbortSignal),
      ),
    );
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1));
    expect(onExported).toHaveBeenCalledWith(3);
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1));
  });

  it('keeps the selection after an error so the request can be retried', async () => {
    const download = vi
      .fn()
      .mockRejectedValueOnce(new Error('请减少选择页面后重试。'))
      .mockResolvedValueOnce({ filename: 'retry.zip', blob: new Blob(['zip']) });
    const user = userEvent.setup();
    renderDialog({ exportApi: { download } });
    const selected = await screen.findByRole('checkbox', { name: '项目 / 设计' });
    await user.click(selected);
    await user.click(screen.getByRole('button', { name: '下载 ZIP' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('请减少选择页面后重试');
    expect(selected).toBeChecked();
    expect(screen.getByText('已选择 1 个页面，将导出 1 个页面')).toBeVisible();

    await user.click(screen.getByRole('button', { name: '下载 ZIP' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
  });

  it('aborts on dismissal, ignores a late result and traps Tab inside the modal', async () => {
    const gate = deferred<{ filename: string; blob: Blob }>();
    let signal: AbortSignal | undefined;
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderDialog({
      exportApi: {
        download: (_selection, requestSignal) => {
          signal = requestSignal;
          return gate.promise;
        },
      },
      onClose,
    });
    await user.click(await screen.findByRole('checkbox', { name: '读书' }));
    const submit = screen.getByRole('button', { name: '下载 ZIP' });
    submit.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: '关闭' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('searchbox', { name: '搜索页面' })).toHaveFocus();

    await user.click(submit);
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(signal?.aborted).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => gate.resolve({ filename: 'late.zip', blob: new Blob(['late']) }));
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });
});

it('keeps export errors persistent and retries the native save from the confirmed archive', async () => {
  configurePlatform({ ...browserPlatform, kind: 'desktop' });
  const blob = new Blob(['confirmed archive']);
  const download = vi.fn(async () => ({ blob, filename: 'export.zip' }));
  nativeSave.mockRejectedValueOnce(new Error('Native save failed')).mockResolvedValueOnce(true);
  const { onClose } = renderDialog({ exportApi: { download } });
  render(<NotificationViewport />);
  await userEvent.click(await screen.findByRole('checkbox', { name: '项目' }));
  await userEvent.click(screen.getByRole('button', { name: '下载 ZIP' }));
  const dialog = within(screen.getByRole('dialog', { name: '导出 Markdown 与附件' }));
  await dialog.findByRole('button', { name: '重试保存' });
  expect(screen.getByRole('checkbox', { name: '项目' })).toBeChecked();
  await userEvent.click(dialog.getByRole('button', { name: '重试保存' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(download).toHaveBeenCalledTimes(1);
  expect(nativeSave).toHaveBeenCalledTimes(2);
  expect(screen.getByText('已保存 1 个页面的 ZIP。')).toBeVisible();
});
