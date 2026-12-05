import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DocumentVersionApi,
  DocumentVersionMetadata,
  DocumentVersionSnapshot,
} from '../../../../src/features/documents/history/use-document-versions';
import { VersionHistory } from '../../../../src/features/documents/history/version-history';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';
import { deferred } from '../../../support/deferred';

afterEach(() => act(clearNotifications));

const version: DocumentVersionMetadata = {
  documentId: 'doc-1',
  revision: 2,
  contentSchemaVersion: 4,
  title: 'Version A',
  savedAt: '2026-09-05T00:00:00.000Z',
  checkpointedAt: '2026-09-05T00:00:00.000Z',
  summary: 'Version A',
};

const structuredVersionContent = {
  type: 'doc' as const,
  content: [
    {
      type: 'heading',
      attrs: { blockId: 'version-heading', level: 2 },
      content: [{ type: 'text', text: 'Version A' }],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'version-list-item' },
              content: [{ type: 'text', text: 'Kept structure' }],
            },
          ],
        },
      ],
    },
  ],
};

function renderHistory(
  options: {
    restoreDisabledReason?: string;
    onCheckpoint?: () => Promise<void>;
    onRestore?: (versionId: string) => Promise<void>;
    getVersion?: (documentId: string, versionId: string) => Promise<DocumentVersionSnapshot>;
    checkpointedAt?: string | undefined;
    versions?: DocumentVersionMetadata[];
    currentContent?: DocumentVersionSnapshot['content'];
  } = {},
) {
  const entry: DocumentVersionMetadata = (() => {
    if ('checkpointedAt' in options && options.checkpointedAt === undefined) {
      const { checkpointedAt: _, ...rest } = version;
      return rest;
    }
    return {
      ...version,
      ...(options.checkpointedAt !== undefined ? { checkpointedAt: options.checkpointedAt } : {}),
    };
  })();
  const api: DocumentVersionApi = {
    list: async () => ({
      items: options.versions ?? [entry],
      nextCursor: null,
    }),
    get: options.getVersion ?? (async () => ({ ...version, content: structuredVersionContent })),
    checkpoint: async () => version,
    restore: async () => ({
      id: 'doc-1',
      workspaceId: 'workspace-1',
      title: 'Version A',
      content: createEmptyDocument('version-block'),
      contentSchemaVersion: 10,
      revision: 3,
      updatedAt: '2026-09-05T00:01:00.000Z',
    }),
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onCheckpoint = options.onCheckpoint ?? vi.fn(async () => undefined);
  const onRestore = options.onRestore ?? vi.fn(async () => undefined);
  const view = render(
    <QueryClientProvider client={queryClient}>
      <VersionHistory
        documentId="doc-1"
        currentSnapshot={{ title: '当前标题', content: options.currentContent ?? createEmptyDocument('current-block') }}
        api={api}
        onCheckpoint={onCheckpoint}
        onRestore={onRestore}
        restoreDisabledReason={options.restoreDisabledReason}
      />
    </QueryClientProvider>,
  );
  return { onCheckpoint, onRestore, queryClient, unmount: view.unmount };
}

describe('VersionHistory', () => {
  it('lists checkpoints, previews the selected structured snapshot and explicitly confirms restore', async () => {
    const user = userEvent.setup();
    const { onRestore } = renderHistory();

    await user.click(await screen.findByRole('button', { name: /Version A/ }));
    expect(await screen.findByLabelText('版本预览')).toHaveTextContent('Version A');
    expect(screen.getByLabelText('版本预览').querySelector('h2')).toHaveTextContent('Version A');
    expect(screen.getByLabelText('版本预览').querySelector('ul')).toHaveTextContent('Kept structure');
    expect(screen.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');
    expect(screen.getByLabelText('版本预览').querySelector('input[type="file"]')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '恢复此版本' }));
    expect(screen.getByRole('dialog', { name: '恢复历史版本？' })).toBeVisible();
    expect(screen.getByLabelText('恢复变更对比')).toHaveTextContent('当前标题');
    expect(screen.getByLabelText('恢复变更对比')).toHaveTextContent('Version A');
    await user.click(screen.getByRole('button', { name: '确认恢复' }));

    await waitFor(() => expect(onRestore).toHaveBeenCalledWith('2'));
  });

  it('creates a checkpoint from an explicit action', async () => {
    const user = userEvent.setup();
    const { onCheckpoint } = renderHistory();

    await user.click(await screen.findByRole('button', { name: '保存当前版本' }));

    expect(onCheckpoint).toHaveBeenCalledOnce();
  });

  it('explains why restore is disabled while uploads still own transient bytes', async () => {
    renderHistory({ restoreDisabledReason: '请先完成或移除正在上传的文件。' });

    await screen.findByRole('button', { name: /Version A/ });
    const restore = await screen.findByRole('button', { name: '恢复此版本' });
    expect(restore).toBeDisabled();
    expect(screen.getByText('请先完成或移除正在上传的文件。')).toBeVisible();
  });

  it('shows a scoped error and retries a failed selected-version preview', async () => {
    const user = userEvent.setup();
    let fail = true;
    const getVersion = vi.fn(async () => {
      if (fail) throw new Error('preview unavailable');
      return { ...version, content: structuredVersionContent };
    });
    renderHistory({ getVersion });

    expect(await screen.findByRole('alert')).toHaveTextContent('无法加载此版本预览。');
    fail = false;
    await user.click(screen.getByRole('button', { name: '重新载入预览' }));

    expect(await screen.findByLabelText('版本预览')).toHaveTextContent('Kept structure');
    expect(getVersion).toHaveBeenCalledTimes(2);
  });
});

it('keeps confirmation bound to the previewed version and traps keyboard focus', async () => {
  const user = userEvent.setup();
  const { onRestore } = renderHistory({ versions: [version, { ...version, revision: 3, summary: 'Version B' }] });
  const restore = await screen.findByRole('button', { name: '恢复此版本' });
  await user.click(restore);
  const confirm = screen.getByRole('button', { name: '确认恢复' });
  expect(confirm).toHaveFocus();
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: '取消' })).toHaveFocus();
  await user.tab();
  expect(confirm).toHaveFocus();
  expect(screen.getByRole('button', { name: /Version B/, hidden: true })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Version B/, hidden: true }));
  await user.click(confirm);
  await waitFor(() => expect(onRestore).toHaveBeenCalledWith('2'));
});

it('cancels confirmation on Escape and restores focus without restoring content', async () => {
  const user = userEvent.setup();
  const { onRestore } = renderHistory();
  const restore = await screen.findByRole('button', { name: '恢复此版本' });
  await user.click(restore);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(restore).toHaveFocus();
  expect(onRestore).not.toHaveBeenCalled();
});

it('shows formatting differences as a read-only preview even when text is unchanged', async () => {
  const user = userEvent.setup();
  renderHistory({
    currentContent: {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'current-block' }, content: [{ type: 'text', text: '加粗' }] }],
    },
    getVersion: async () => ({
      ...version,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'current-block' },
            content: [{ type: 'text', text: '加粗', marks: [{ type: 'bold' }] }],
          },
        ],
      },
    }),
  });
  await user.click(await screen.findByText('查看格式与结构变化'));
  const after = await screen.findByRole('textbox', { name: '恢复后块只读对比' });
  expect(after.querySelector('strong')).toHaveTextContent('加粗');
  expect(after).toHaveAttribute('contenteditable', 'false');
});

it.each([
  ['2026-09-05T00:00:00.000Z', '手动版本'],
  [undefined, '自动保存'],
] as const)('labels checkpointedAt %s as %s', async (checkpointedAt, label) => {
  renderHistory({ checkpointedAt });
  expect(await screen.findByText(label)).toBeVisible();
});

it('reports a confirmed checkpoint result', async () => {
  const onCheckpoint = vi.fn(async () => {});
  renderHistory({ onCheckpoint });
  render(<NotificationViewport />);
  await userEvent.click(screen.getByRole('button', { name: '保存当前版本' }));
  expect(await screen.findByText('已创建当前页面的检查点。')).toBeVisible();
  expect(onCheckpoint).toHaveBeenCalledTimes(1);
});

it('only refreshes metadata after a confirmed checkpoint followed by list failure', async () => {
  const { queryClient, onCheckpoint } = renderHistory();
  render(<NotificationViewport />);
  vi.spyOn(queryClient, 'invalidateQueries').mockRejectedValueOnce(new Error('list refresh failed'));
  await userEvent.click(screen.getByRole('button', { name: '保存当前版本' }));
  await screen.findByRole('button', { name: '刷新历史' });
  await userEvent.click(screen.getByRole('button', { name: '刷新历史' }));
  expect(onCheckpoint).toHaveBeenCalledTimes(1);
  expect(screen.getByText('历史列表已刷新。')).toBeVisible();
});

it('does not recreate notifications after the history UI unmounts and session feedback is cleared', async () => {
  const gate = deferred<void>();
  const { unmount } = renderHistory({ onCheckpoint: () => gate.promise });
  render(<NotificationViewport />);
  await userEvent.click(screen.getByRole('button', { name: '保存当前版本' }));
  unmount();
  act(clearNotifications);
  await act(async () => gate.resolve());
  expect(screen.queryByText('已创建当前页面的检查点。')).not.toBeInTheDocument();
});

it('switches review between diff and full text and returns focus to the trigger', async () => {
  const user = userEvent.setup();
  renderHistory();
  const trigger = screen.getByRole('button', { name: '打开对比审阅' });
  await user.click(trigger);
  const review = screen.getByRole('dialog', { name: '历史版本审阅' });
  expect(await screen.findByLabelText('恢复变更对比')).toBeVisible();
  await user.click(screen.getByRole('radio', { name: '全文' }));
  expect(screen.queryByLabelText('恢复变更对比')).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');
  await user.click(screen.getByRole('radio', { name: '差异' }));
  expect(screen.getByLabelText('恢复变更对比')).toBeVisible();
  await user.keyboard('{Escape}');
  expect(review).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('reports a failed restore without claiming success or retrying the write', async () => {
  const user = userEvent.setup();
  const onRestore = vi.fn(async () => {
    throw new Error('unknown write result');
  });
  renderHistory({ onRestore });
  await user.click(await screen.findByRole('button', { name: '恢复此版本' }));
  await user.click(screen.getByRole('button', { name: '确认恢复' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('未能确认历史恢复结果');
  expect(onRestore).toHaveBeenCalledOnce();
});

it('keeps the previously viewed revision visible with inline loading while fetching another revision and disables restore until settled', async () => {
  const user = userEvent.setup();
  const secondRevision = deferred<DocumentVersionSnapshot>();
  const versionThree: DocumentVersionMetadata = {
    ...version,
    revision: 3,
    title: 'Version B',
    summary: 'Version B',
  };
  renderHistory({
    versions: [version, versionThree],
    getVersion: (_documentId, versionId) =>
      versionId === '3' ? secondRevision.promise : Promise.resolve({ ...version, content: structuredVersionContent }),
  });

  expect(await screen.findByLabelText('版本预览')).toHaveTextContent('Version A');
  expect(screen.getByRole('button', { name: '恢复此版本' })).toBeEnabled();

  await user.click(screen.getByRole('button', { name: /Version B/ }));
  // Previous revision stays visible without replacing the pane with a full loading placeholder.
  expect(screen.getByLabelText('版本预览')).toHaveTextContent('Version A');
  expect(screen.queryByText('正在载入预览…')).not.toBeInTheDocument();
  expect(screen.getByRole('status', { name: '正在切换版本预览' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '恢复此版本' })).toBeDisabled();

  await act(async () => {
    secondRevision.resolve({
      ...versionThree,
      content: createEmptyDocument('version-3-block'),
    });
  });

  await waitFor(() => expect(screen.getByLabelText('版本预览')).toHaveTextContent('Version B'));
  expect(screen.getByRole('button', { name: '恢复此版本' })).toBeEnabled();
});
