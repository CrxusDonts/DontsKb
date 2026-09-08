import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { DocumentVersionApi, DocumentVersionMetadata, DocumentVersionSnapshot } from '../../../../src/features/documents/use-document-versions';
import { VersionHistory } from '../../../../src/features/documents/version-history';

const version: DocumentVersionMetadata = {
  id: 'version-1', documentId: 'doc-1', revision: 2, contentSchemaVersion: 1, title: 'Version A',
  actorId: 'user-1', source: 'web', reason: 'checkpoint', summary: 'Version A',
  createdAt: '2026-09-05T00:00:00.000Z',
};

const structuredVersionContent = {
  type: 'doc' as const,
  content: [
    { type: 'heading', attrs: { blockId: 'version-heading', level: 2 }, content: [{ type: 'text', text: 'Version A' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', attrs: { blockId: 'version-list-item' }, content: [{ type: 'text', text: 'Kept structure' }] }] }] },
  ],
};

function renderHistory(options: {
  reason?: DocumentVersionMetadata['reason'];
  restoreDisabledReason?: string;
  onCheckpoint?: () => Promise<void>;
  onRestore?: (versionId: string) => Promise<void>;
  getVersion?: () => Promise<DocumentVersionSnapshot>;
} = {}) {
  const api: DocumentVersionApi = {
    list: async () => ({ items: [{ ...version, reason: options.reason ?? version.reason }], nextCursor: null }),
    get: options.getVersion ?? (async () => ({ ...version, content: structuredVersionContent })),
    checkpoint: async () => version,
    restore: async () => ({
      id: 'doc-1', workspaceId: 'workspace-1', title: 'Version A', content: createEmptyDocument('version-block'),
      contentSchemaVersion: 2, revision: 3, updatedAt: '2026-09-05T00:01:00.000Z',
    }),
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onCheckpoint = options.onCheckpoint ?? vi.fn(async () => undefined);
  const onRestore = options.onRestore ?? vi.fn(async () => undefined);
  render(
    <QueryClientProvider client={queryClient}>
      <VersionHistory
        documentId="doc-1"
        api={api}
        onCheckpoint={onCheckpoint}
        onRestore={onRestore}
        restoreDisabledReason={options.restoreDisabledReason}
      />
    </QueryClientProvider>,
  );
  return { onCheckpoint, onRestore };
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
    await user.click(screen.getByRole('button', { name: '确认恢复' }));

    await waitFor(() => expect(onRestore).toHaveBeenCalledWith('version-1'));
  });

  it('creates a checkpoint from an explicit action', async () => {
    const user = userEvent.setup();
    const { onCheckpoint } = renderHistory();

    await user.click(await screen.findByRole('button', { name: '创建检查点' }));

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


it.each([['before-change', '外部修改前'], ['change', '外部修改']] as const)('labels API history reason %s', async (reason, label) => {
  renderHistory({ reason });
  expect(await screen.findByText(new RegExp(label))).toBeVisible();
});
